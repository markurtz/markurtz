// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The built site's search index, with no browser: Pagefind's own script searches the index the
// build wrote, its files answered from disk. The index finds a recipe by its title and a Lab project
// by one of its tags, and holds exactly the pages search covers: never the client portal, a shared
// link, a photo's own page, an embed or a page kept out of search engines.
// @vitest-environment jsdom
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { searchable } from "../../src/lib/search";
import { builtSite, type BuiltPage } from "../helpers/site";
import { server } from "../helpers/setup";

const site = builtSite();
const PAGES: readonly BuiltPage[] = [...site.pages.values()];

/** Where the index's files are asked for: an address MSW answers from the build. */
const ORIGIN = "http://search.test";

/** Pagefind's browser API, as much of it as these tests use. */
interface Pagefind {
  options: (o: Record<string, unknown>) => Promise<void>;
  init: () => Promise<void>;
  search: (q: string | null) => Promise<{ results: { data: () => Promise<Found> }[] }>;
}

/** One result's data. */
interface Found {
  url: string;
  meta: { title?: string; section?: string };
}

let pagefind: Pagefind;

/** Every result for a query; `null` lists the whole index. */
const search = async (q: string | null): Promise<Found[]> =>
  Promise.all((await pagefind.search(q)).results.map((r) => r.data()));

/** A result's page path under the base, without its query. */
const pathOf = (url: string): string => url.replace(/^\//, "").replace(/\?.*$/, "");

/** The value of a built page's search title. */
const titleOf = (page: BuiltPage): string =>
  page.doc.querySelector('meta[data-pagefind-meta^="title"]')?.getAttribute("content") ?? "";

/** Whether a built page marks its main content for the index. */
const indexed = (page: BuiltPage): boolean =>
  page.doc.querySelector("[data-pagefind-body]") !== null;

/** Whether a built page is kept out of search engines. */
const noindex = (page: BuiltPage): boolean =>
  /noindex/.test(page.doc.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "");

/** Answers the index's files from the build (MSW drops a test's handlers after it). */
const fromBuild = (): void => {
  server.use(
    http.get(`${ORIGIN}/*`, async ({ request }) => {
      const path = decodeURIComponent(new URL(request.url).pathname);
      return new HttpResponse(await readFile(join(site.dir, path)));
    }),
  );
};

beforeEach(fromBuild);

beforeAll(async () => {
  fromBuild();
  const url = pathToFileURL(join(site.dir, "pagefind/pagefind.js")).href;
  pagefind = (await import(/* @vite-ignore */ url)) as Pagefind;
  await pagefind.options({ basePath: `${ORIGIN}/pagefind/`, baseUrl: site.base });
  await pagefind.init();
});

/** The client portal, under either address, and shared links. */
const PRIVATE = /^studio\/clients\/|^s\//;
/** A photo's or film's own page. */
const PHOTO = /^studio\/albums\/[^/]+\/(?:\d+|film)\/$/;

describe("the search index", { tags: ["smoke"] }, () => {
  test("finds each recipe by its title, under Lab", async () => {
    // Every recipe page of its own is in.
    const recipes = PAGES.filter(
      (p) => /^lab\/recipes\/[^/]+\/$/.test(p.path) && p.doc.querySelector("[data-pagefind-body]"),
    );
    expect(recipes.length).toBeGreaterThan(0);
    const found = await Promise.all(
      recipes.map(async (recipe) => {
        const title = titleOf(recipe);
        const hit = (await search(title)).find((f) => pathOf(f.url) === recipe.path);
        return [recipe.path, title, hit?.meta.section] as const;
      }),
    );
    expect(found).toEqual(recipes.map((r) => [r.path, expect.stringMatching(/./), "lab"]));
  });

  test("finds each Lab project by its first tag, though its page doesn't show its tags", async () => {
    const tagged = PAGES.filter((p) => /^lab\/projects\/[^/]+\/$/.test(p.path)).flatMap((p) => {
      const words = p.doc.querySelector("[data-search-words]")?.getAttribute("data-search-words");
      return words ? [[p.path, words.split(", ")[0] as string] as const] : [];
    });
    expect(tagged.length).toBeGreaterThan(0);
    const found = await Promise.all(
      tagged.map(async ([path, tag]) => {
        const urls = (await search(tag)).map((f) => pathOf(f.url));
        return [path, tag, urls.includes(path)] as const;
      }),
    );
    expect(found).toEqual(tagged.map(([path, tag]) => [path, tag, true]));
  });
});

describe("what the index holds", { tags: ["sanity"] }, () => {
  test("exactly the pages search covers, each under its section", async () => {
    const pages = (await search(null)).filter((f) => !f.url.includes("?"));
    const expected = PAGES.filter((p) => p.path.endsWith("/") || p.path === "")
      .filter((p) => searchable(p.path, noindex(p)))
      .map((p) => p.path)
      .toSorted();
    expect(pages.map((f) => pathOf(f.url)).toSorted()).toEqual(expected);
    for (const f of pages) expect(f.meta.section).toMatch(/^(professional|lab|studio|blog|site)$/);
  });

  test("never a client page, a shared link, a photo's page, an embed or a noindex page", async () => {
    const urls = (await search(null)).map((f) => pathOf(f.url));
    expect(urls.length).toBeGreaterThan(0);
    const noindexed = new Set(PAGES.filter(noindex).map((p) => p.path));
    expect(
      urls.filter(
        (u) => PRIVATE.test(u) || PHOTO.test(u) || u.startsWith("embed/") || noindexed.has(u),
      ),
    ).toEqual([]);
  });

  test("the words on the client portal and a shared link's page find neither", async () => {
    const privatePages = PAGES.filter((p) => PRIVATE.test(p.path));
    expect(privatePages.length).toBeGreaterThan(0);
    const queries = [
      ...privatePages.map((p) => p.doc.querySelector("h1")?.textContent?.trim() ?? ""),
      "client",
      "gallery",
      "shared",
    ].filter(Boolean);
    const found = await Promise.all(queries.map(async (q) => search(q)));
    expect(
      found
        .flat()
        .map((f) => pathOf(f.url))
        .filter((u) => PRIVATE.test(u)),
    ).toEqual([]);
  });
});

describe("the built pages", { tags: ["sanity"] }, () => {
  test("controls, hidden banners and strips of other pages' links are kept out of what a page is found by", () => {
    const CHROME =
      "[data-share], [data-dock], [data-toolbar], .toolbar, [data-filters], [data-empty], " +
      ".tk-fors, .tk-used, [data-saved-gals], [data-saved-none], .post-strip, .ph-up, .ph-sep";
    const found = PAGES.filter(indexed).flatMap((p) => Array.from(p.doc.querySelectorAll(CHROME)));
    expect(found.length).toBeGreaterThan(100);
    expect(
      found.filter((el) => !el.closest("[data-pagefind-ignore]")).map((el) => el.className),
    ).toEqual([]);
  });

  test("no photo's or film's own page carries data-pagefind-body", () => {
    const photos = PAGES.filter((p) => PHOTO.test(p.path));
    expect(photos.length).toBeGreaterThan(0);
    expect(photos.filter(indexed).map((p) => p.path)).toEqual([]);
  });

  test("no private, embed or noindex page carries data-pagefind-body", () => {
    const out = PAGES.filter(
      (p) => PRIVATE.test(p.path) || p.path.startsWith("embed/") || noindex(p),
    );
    expect(out.length).toBeGreaterThan(0);
    expect(out.filter(indexed).map((p) => p.path)).toEqual([]);
  });

  test("the client portal and shared links show no search button or pop-up", () => {
    expect(
      PAGES.filter((p) => PRIVATE.test(p.path))
        .filter((p) => p.doc.querySelector("[data-search-open], [data-search-dialog]"))
        .map((p) => p.path),
    ).toEqual([]);
  });

  test("no page links the search index or its script before the pop-up opens", () => {
    expect(
      PAGES.filter((p) => /<(?:link|script)[^>]+pagefind/.test(p.html)).map((p) => p.path),
    ).toEqual([]);
  });
});
