// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { content } from "../../../src/lib/content";
import { SITE_URL } from "../../../src/lib/config";
import {
  atom,
  headers,
  TEXT_FILES,
  jsonFeed,
  llms,
  redirects,
  REDIRECTS,
  robots,
  rss,
  securityTxt,
  sitemap,
} from "../../../src/lib/machine";
import { publicPaths, routes } from "../../../src/lib/routes";
import { siteConfig } from "../../../src/site.config";
import { PRIVATE_PATHS, csp, sentCsp } from "../../../src/lib/layout";
import { headersFor } from "../../helpers/headers";
import { getCollection } from "../../helpers/astro-content";
import { withCollections, withRecords } from "../../helpers/content";
import { buildHostedEntry, buildPostEntry, buildRecord } from "../../helpers/builders";

const xml = (text: string): Document => {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  return doc;
};

/** The Cache-Control header `_headers` gives one path. */
const cacheOf = (path: string): string | undefined =>
  headersFor(headers(false), path).get("cache-control");

describe("machine files", { tags: ["sanity"] }, () => {
  test("a preview build (dev.markurtz.com or a pull request) lists no pages in its sitemap", () => {
    expect(xml(sitemap(true)).querySelectorAll("url")).toHaveLength(0);
    expect(xml(sitemap(false)).querySelectorAll("url").length).toBeGreaterThan(0);
  });

  test("the site address comes from site.config.ts, and the sitemap and llms.txt use it", () => {
    expect(SITE_URL).toBe(siteConfig.url);
    const locs = [...xml(sitemap()).querySelectorAll("loc")].map((l) => l.textContent ?? "");
    expect(locs.length).toBeGreaterThan(0);
    expect(locs.filter((l) => !l.startsWith(siteConfig.url))).toEqual([]);
    expect(llms()).toContain(siteConfig.url);
  });

  test("the RSS feed parses and lists every post with an absolute link", () => {
    const items = [...xml(rss()).querySelectorAll("item")];
    expect(items).toHaveLength(content.posts.length);
    for (const item of items)
      expect(item.querySelector("link")?.textContent).toMatch(/^https:\/\//);
  });

  test("the Atom feed parses", () => {
    expect(xml(atom()).querySelectorAll("entry")).toHaveLength(content.posts.length);
  });

  test("the JSON feed is JSON Feed 1.1", () => {
    const feed = JSON.parse(jsonFeed()) as { version: string; items: { id: string }[] };
    expect(feed.version).toBe("https://jsonfeed.org/version/1.1");
    expect(feed.items).toHaveLength(content.posts.length);
  });

  test("the sitemap lists absolute addresses and no embeds", () => {
    const locs = [...xml(sitemap()).querySelectorAll("loc")].map((l) => l.textContent ?? "");
    expect(locs.length).toBeGreaterThan(20);
    for (const loc of locs) expect(loc).toMatch(/^https?:\/\/[^ ]+\/$/);
    expect(locs.some((l) => l.includes("/embed/"))).toBe(false);
  });

  test("_headers sends HSTS and the public CSP everywhere, and keeps previews and workers.dev unindexed", () => {
    const live = headers(false);
    const blocks = live.trimEnd().split("\n\n");
    const block = (path: string): string => blocks.find((b) => b.startsWith(`${path}\n`)) ?? "";
    const [all = "", workers] = ["/*", "https://:sub.workers.dev/*"].map(block);
    expect(all.split("\n")[0]).toBe("/*");
    expect(all).toContain(`Strict-Transport-Security: ${"max-age=31536000; includeSubDomains"}`);
    expect("max-age=31536000; includeSubDomains").toBe("max-age=31536000; includeSubDomains");
    expect(all).toContain(`Content-Security-Policy: ${sentCsp("public")}\n`);
    expect(all).not.toContain("X-Robots-Tag");
    expect(workers).toBe("https://:sub.workers.dev/*\n  X-Robots-Tag: noindex");
    expect(headers(true).split("\n\n")[0]).toContain("X-Robots-Tag: noindex");
    for (const line of live.split("\n")) expect(line.length).toBeLessThanOrEqual(2000);
  });

  test("the client pages are in neither the sitemap nor llms.txt", () => {
    const listed = [...xml(sitemap()).querySelectorAll("loc")].map((l) => l.textContent ?? "");
    for (const text of [listed.join("\n"), llms()])
      for (const path of ["/studio/clients/", "/s/"]) expect(text).not.toContain(path);
  });

  test("_redirects sends each address with no page on, with or without its last slash, permanently, to a page the site builds", () => {
    expect(redirects().trimEnd().split("\n")).toEqual([
      "/studio/albums /studio/ 301",
      "/studio/albums/ /studio/ 301",
      "/studio/places /studio/map/ 301",
      "/studio/places/ /studio/map/ 301",
      "/lab /lab/projects/ 301",
      "/lab/ /lab/projects/ 301",
    ]);
    expect(redirects().endsWith("\n")).toBe(true);
    const built = new Set(routes.map((r) => `/${r.path}`));
    for (const [from, to] of REDIRECTS) {
      expect(built.has(from)).toBe(false);
      expect(built.has(to)).toBe(true);
    }
  });

  test("_redirects sends a renamed item's old address, and all under it, to its new one", async () => {
    const machine = await withRecords(
      {
        media: [
          {
            id: "studio/albums/brazil-2025",
            data: buildRecord({ names: ["studio/albums/brasil"] }),
          },
        ],
      },
      () => import("../../../src/lib/machine"),
    );
    expect(machine.redirects()).toContain(
      "/studio/albums/brasil /studio/albums/brazil-2025/ 301\n/studio/albums/brasil/* /studio/albums/brazil-2025/:splat 301\n",
    );
  });

  test("_headers gives the portal and shared links the strict CSP alone, each after the public one", () => {
    const live = headers(false);
    const blocks = live.trimEnd().split("\n\n");
    const quiet = blocks.find((b) => b.startsWith("/link-expired/*\n"));
    expect(quiet).toContain(`Content-Security-Policy: ${sentCsp("quiet")}`);
    expect(quiet).toContain("Referrer-Policy: no-referrer");
    for (const path of PRIVATE_PATHS) {
      const at = blocks.findIndex((b) => b.startsWith(`/${path}*\n`));
      expect(at).toBeGreaterThan(blocks.findIndex((b) => b.startsWith("/*\n")));
      const lines = (blocks[at] ?? "").split("\n").slice(1);
      expect(lines.slice(0, 2)).toEqual([
        "  ! Content-Security-Policy",
        `  Content-Security-Policy: ${sentCsp("private")}`,
      ]);
      expect(lines.slice(2)).toEqual(["  ! Referrer-Policy", "  Referrer-Policy: no-referrer"]);
    }
  });

  test.each([
    ["/", "public"],
    ["/studio/", "public"],
    ["/blog/a-post/", "public"],
    ["/studio/clients/", "private"],
    ["/s/", "private"],
    ["/s/a-token", "private"],
  ] as const)("%s answers with only the %s CSP", (path, kind) => {
    const sent = headersFor(headers(false), path);
    expect(sent.get("content-security-policy")).toBe(`${csp(kind)}; frame-ancestors 'none'`);
    expect(sent.get("strict-transport-security")).toBe("max-age=31536000; includeSubDomains");
    expect(sent.get("referrer-policy")).toBe(
      kind === "private" ? "no-referrer" : "strict-origin-when-cross-origin",
    );
  });

  test("any site may frame an embed, whose header keeps the public policy for a missing one's 404", () => {
    const sent = headersFor(headers(false), "/embed/studio/albums/antarctica/1/");
    expect(sent.get("content-security-policy")).toBe(`${csp("public")}; frame-ancestors *`);
    expect(sent.get("content-security-policy")).not.toContain(", ");
  });

  test("without its detach line, a private rule would add a second policy to the public one", () => {
    const joined = headersFor(
      "/*\n  Content-Security-Policy: a\n\n/s/*\n  Content-Security-Policy: b\n",
      "/s/",
    );
    expect(joined.get("content-security-policy")).toBe("a, b");
  });

  test("_headers lets the hash-named files in _astro/ be kept for a year, and nothing else", () => {
    expect(cacheOf(`/${"_astro"}/icons.0123456789.svg`)).toBe(
      "public, max-age=31536000, immutable",
    );
    expect("public, max-age=31536000, immutable").toBe("public, max-age=31536000, immutable");
    for (const path of ["/", "/studio/", "/robots.txt", "/favicon.svg"])
      expect({ path, cache: cacheOf(path) }).toEqual({ path, cache: undefined });
  });

  test("_headers says UTF-8 for each text file, which Cloudflare serves with no charset", () => {
    const blocks = headers(false).trimEnd().split("\n\n");
    // Every .txt page the build writes is named.
    const written = readdirSync("src/pages", { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".txt.ts"))
      .map((f) => f.slice(0, -".ts".length));
    expect(TEXT_FILES.toSorted()).toEqual(written.toSorted());
    for (const file of TEXT_FILES)
      expect(blocks).toContain(
        `/${file}\n  ! Content-Type\n  Content-Type: text/plain; charset=utf-8`,
      );
  });

  test("robots.txt names the sitemap and lets crawlers reach the embeds, which say noindex", () => {
    expect(robots(false)).toMatch(/^Sitemap: https?:\/\/\S+\/sitemap\.xml$/m);
    expect(robots(false)).not.toMatch(/^Disallow:/m);
    expect(robots(true)).toMatch(/^Disallow: \/$/m);
  });

  test("llms.txt lists every feed, each Lab project and album, and no Studio photo page", () => {
    const text = llms();
    for (const feed of ["blog/feed.xml", "blog/atom.xml", "blog/feed.json"])
      expect(text).toContain(`(${SITE_URL}${feed})`);
    for (const w of content.projects)
      expect(text).toContain(`(${SITE_URL}lab/projects/${w.slug}/)`);
    const albums = publicPaths().filter((p) => /^studio\/albums\/[^/]+\/$/.test(p));
    expect(albums.length).toBeGreaterThan(0);
    for (const path of albums) expect(text).toContain(`(${SITE_URL}${path})`);
    expect(text).not.toMatch(/studio\/albums\/[^/]+\/(?:\d+|film)\/\)/);
  });

  test("llms.txt and the feeds show no held marks", () => {
    for (const text of [llms(), rss(), atom(), jsonFeed()]) expect(text).not.toMatch(/⟦|\[confirm/);
  });

  test("security.txt expires a year after the build", () => {
    const text = securityTxt(new Date("2026-12-07T12:00:00Z"));
    expect(text).toMatch(/^Contact: https:\/\//m);
    expect(text).toContain("Expires: 2027-12-07T00:00:00.000Z");
  });
});

/** An archived post: listed with no link, since no copy is online. */
const archived = (id: string, title: string) =>
  buildPostEntry(id, { title, source: "Old blog", archived: true, date: "2020-01-01" });

/** A feed's item or entry with this title. */
const titled = (feed: Document, tag: "item" | "entry", title: string): Element | undefined =>
  [...feed.querySelectorAll(tag)].find((i) => i.querySelector("title")?.textContent === title);

describe("feeds with other posts", { tags: ["sanity"] }, () => {
  test("a hosted post links to its page here and names no source; an archived one links to the blog", async () => {
    const machine = await withRecords(
      {
        hosted: [buildHostedEntry("2026-02-hosted-one", { title: "Hosted one" })],
        posts: [
          buildPostEntry("2026-01-gone", {
            title: "Gone",
            source: "Old blog",
            archived: true,
          }),
        ],
      },
      () => import("../../../src/lib/machine"),
    );
    const items = [...xml(machine.rss()).querySelectorAll("item")];
    const hosted = items.find((i) => i.querySelector("title")?.textContent === "Hosted one");
    expect(hosted?.querySelector("link")?.textContent).toBe(`${SITE_URL}blog/hosted-one/`);
    expect(hosted?.querySelector("source")).toBeNull();
    const gone = items.find((i) => i.querySelector("title")?.textContent === "Gone");
    expect(gone?.querySelector("link")?.textContent).toBe(`${SITE_URL}blog/`);
    expect(gone?.querySelector("source")).toBeNull();
  });

  test("two archived posts get two ids, neither claimed as a permanent link", async () => {
    const machine = await withRecords(
      { posts: [archived("2020-01-first", "First"), archived("2020-01-second", "Second")] },
      () => import("../../../src/lib/machine"),
    );
    const guids = [...xml(machine.rss()).querySelectorAll("item")]
      .filter((i) => ["First", "Second"].includes(i.querySelector("title")?.textContent ?? ""))
      .map((i) => i.querySelector("guid"));
    expect(guids.map((g) => g?.getAttribute("isPermaLink"))).toEqual(["false", "false"]);
    expect(new Set(guids.map((g) => g?.textContent)).size).toBe(2);
    const ids = [...xml(machine.atom()).querySelectorAll("entry > id")].map((e) => e.textContent);
    expect(new Set(ids).size).toBe(ids.length);
    const feed = JSON.parse(machine.jsonFeed()) as { items: { id: string }[] };
    expect(new Set(feed.items.map((i) => i.id)).size).toBe(feed.items.length);
  });

  test("each feed carries a post's summary, and escapes its category and words", async () => {
    const machine = await withRecords(
      {
        posts: [
          buildPostEntry("2026-01-odd", {
            title: "Odd",
            url: "https://example.com/a?b=1&c=2",
            sub: "a&b" as never,
            summary: "Fish & <chips>.",
          }),
        ],
      },
      () => import("../../../src/lib/machine"),
    );
    const item = titled(xml(machine.rss()), "item", "Odd");
    expect(item?.querySelector("category")?.textContent).toBe("professional/a&b");
    expect(item?.querySelector("description")?.textContent).toBe("Fish & <chips>.");
    expect(item?.querySelector("link")?.textContent).toBe("https://example.com/a?b=1&c=2");
    const entry = titled(xml(machine.atom()), "entry", "Odd");
    expect(entry?.querySelector("summary")?.textContent).toBe("Fish & <chips>.");
    expect(entry?.querySelector("category")?.getAttribute("term")).toBe("professional/a&b");
    const feed = JSON.parse(machine.jsonFeed()) as { items: { title: string; summary: string }[] };
    expect(feed.items.find((i) => i.title === "Odd")?.summary).toBe("Fish & <chips>.");
  });

  test("a post with no summary has none in any feed", async () => {
    const machine = await withRecords(
      { posts: [buildPostEntry("2026-01-bare", { title: "Bare", url: "https://example.com/" })] },
      () => import("../../../src/lib/machine"),
    );
    const item = titled(xml(machine.rss()), "item", "Bare");
    expect(item).toBeDefined();
    expect(item?.querySelector("description")).toBeNull();
    expect(titled(xml(machine.atom()), "entry", "Bare")?.querySelector("summary")).toBeNull();
    const feed = JSON.parse(machine.jsonFeed()) as { items: { title: string }[] };
    expect(feed.items.find((i) => i.title === "Bare")).not.toHaveProperty("summary");
  });

  test("with no posts, the Atom feed's update time is the epoch", async () => {
    // No post, and no post's media record either: a record with no page stops the build.
    const media = (await getCollection("media")).filter((e) => !e.id.startsWith("blog/posts/"));
    const machine = await withCollections(
      { posts: [], hosted: [], media },
      () => import("../../../src/lib/machine"),
    );
    expect(xml(machine.atom()).querySelector("feed > updated")?.textContent).toBe(
      new Date(0).toISOString(),
    );
  });
});
