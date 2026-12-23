// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel's routes behind the tool's guard: the page an address shows, every page, and writes
// at once, refused with 409 and the page as it is now when the file changed since it was read.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { Jobs } from "../../../src/app/jobs.ts";
import { appOf, KEY_COOKIE } from "../../../src/app/server.ts";
import { galleryReader } from "../../../src/app/status.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { stampOf } from "../../../src/site/document.ts";
import { probe } from "../../../src/sync/make/video.ts";
import { scratch } from "../../helpers/media.ts";

const KEY = "launch-key";
const PORT = 5197;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ABOUT = "title: About\nsummary: Hi.\n";

let site = "";
let app: ReturnType<typeof appOf>;

beforeEach(() => {
  site = scratch();
  mkdirSync(join(site, "src/content/about"), { recursive: true });
  writeFileSync(join(site, "src/content/about/page.yaml"), ABOUT);
  vi.stubEnv("MEDIA_SITE", site);
  app = appOf({
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: join(site, "settings.yaml"),
    jobs: new Jobs(() => ({ dev: false })),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  });
  return () => vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Calls a panel route as the panel does, from the site's own page. */
const call = (path: string, init: RequestInit = {}) =>
  app.request(`/api/site${path}`, {
    ...init,
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
  });

/** Writes the page as the panel does. */
const put = (body: unknown) => call("/page", { method: "PUT", body: JSON.stringify(body) });

describe("the panel's routes", { tags: ["smoke"] }, () => {
  test("read the page an address shows, and every page", async () => {
    const page = await call(`/page?address=${encodeURIComponent("/about/")}`);
    expect(await page.json()).toMatchObject({ title: "About", stamp: stampOf(ABOUT) });
    const none = await call("/page?address=%2Fnowhere%2F");
    expect(await none.json()).toEqual({ address: "/nowhere/" });
    expect(await (await call("/pages")).json()).toEqual([{ address: "/about/", title: "About" }]);
    expect((await call("/page")).status).toBe(400);
  });

  test("write at once, refuse a stale stamp with the page as it is, and say why a write can't be", async () => {
    const wrote = await put({
      address: "/about/",
      stamp: stampOf(ABOUT),
      edits: [{ path: ["summary"], value: "Hello." }],
    });
    expect(wrote.status).toBe(200);
    expect(readFileSync(join(site, "src/content/about/page.yaml"), "utf8")).toBe(
      "title: About\nsummary: Hello.\n",
    );
    const stale = await put({
      address: "/about/",
      stamp: stampOf(ABOUT),
      edits: [{ path: ["title"], value: "x" }],
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: "about/page.yaml changed since the panel read it",
      page: { summary: "Hello." },
    });
    const bad = await put({
      address: "/nowhere/",
      stamp: "x",
      edits: [{ path: ["title"], value: "x" }],
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "/nowhere/ has no page.yaml to write to" });
    expect((await put({ address: "/about/", stamp: "x", edits: [] })).status).toBe(400);
    expect((await put({ address: "/about/", stamp: "x", edits: [{ path: [-1] }] })).status).toBe(
      400,
    );
  });
});

/** A content folder with a recipe list, two recipes, one using the other, and the settings. */
/** Writes a file of the content folder. */
const at = (file: string, text: string): void => {
  mkdirSync(join(site, "src/content", file, ".."), { recursive: true });
  writeFileSync(join(site, "src/content", file), text);
};

const recipes = (): void => {
  at("site.yaml", "labels:\n  recipes:\n    course: [main, bread]\n");
  at("lab/recipes/page.yaml", "title: Recipes\nbody:\n  - cards: recipe\n");
  at("lab/recipes/rolls/page.yaml", "title: Rolls\nfacts:\n  course: bread\n");
  at("lab/recipes/rolls/recipe.cook", "Mix @flour{2%cups}.\n");
  at("lab/recipes/chili/page.yaml", "title: Chili\nfacts:\n  course: main\n");
  at("lab/recipes/chili/recipe.cook", "Serve with @./rolls{2}.\n");
};
const post = (path: string, body: unknown) =>
  call(path, { method: "POST", body: JSON.stringify(body) });
const json = async (res: Response | Promise<Response>): Promise<unknown> => (await res).json();

describe("the panel's routes for an entry's life", { tags: ["sanity"] }, () => {
  test("say what a page's life holds, and what + New asks", async () => {
    recipes();
    expect(await json(call("/life?address=%2Flab%2Frecipes%2Frolls%2F"))).toMatchObject({
      kind: "recipe",
      usedBy: [{ address: "/lab/recipes/chili/", form: "cook" }],
    });
    expect(await json(call("/new?kind=recipe"))).toMatchObject({ asks: ["course", "servings"] });
    expect((await call("/life?address=%2Fnowhere%2F")).status).toBe(400);
  });

  test("make and copy an entry, and copy a row", async () => {
    recipes();
    expect(
      await json(
        post("/new", {
          kind: "recipe",
          title: "Buns",
          facts: { course: "bread", servings: 8 },
        }),
      ),
    ).toMatchObject({ ok: true, address: "/lab/recipes/buns/" });
    expect(
      await json(post("/duplicate", { address: "/lab/recipes/chili/", title: "Chili, hot" })),
    ).toMatchObject({ ok: true, address: "/lab/recipes/chili-hot/" });
    const list = "title: Recipes\nbody:\n  - cards: recipe\n";
    const row = await post("/row/duplicate", {
      address: "/lab/recipes/",
      stamp: stampOf(list),
      row: 0,
    });
    expect(row.status).toBe(200);
    const stale = await post("/row/duplicate", {
      address: "/lab/recipes/",
      stamp: stampOf(list),
      row: 0,
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ page: { title: "Recipes" } });
  });

  test("rename and delete after their plans, and refuse a plan a file changed under", async () => {
    recipes();
    const plan = (await json(call("/rename?address=%2Flab%2Frecipes%2Frolls%2F&slug=buns"))) as {
      stamp: string;
    };
    writeFileSync(join(site, "src/content/lab/recipes/chili/recipe.cook"), "Serve @./rolls{}.\n");
    const stale = await post("/rename", {
      address: "/lab/recipes/rolls/",
      slug: "buns",
      stamp: plan.stamp,
    });
    expect(stale.status).toBe(409);
    const now = ((await stale.json()) as { plan: { stamp: string } }).plan;
    expect(
      (await post("/rename", { address: "/lab/recipes/rolls/", slug: "buns", stamp: now.stamp }))
        .status,
    ).toBe(200);
    expect(readFileSync(join(site, "src/content/lab/recipes/chili/recipe.cook"), "utf8")).toBe(
      "Serve @./buns{}.\n",
    );
    const gone = (await json(call("/delete?address=%2Flab%2Frecipes%2Fbuns%2F"))) as {
      stamp: string;
    };
    expect((await post("/delete", { address: "/lab/recipes/buns/", stamp: "old" })).status).toBe(
      409,
    );
    expect(
      await json(post("/delete", { address: "/lab/recipes/buns/", stamp: gone.stamp })),
    ).toMatchObject({ next: "/lab/recipes/" });
  });

  test("a plan or a row copy refused for another reason says why", async () => {
    recipes();
    const site = await post("/rename", { address: "/lab/recipes/", slug: "x", stamp: "s" });
    expect(site.status).toBe(400);
    expect(await site.json()).toMatchObject({ error: expect.stringMatching(/site's own/) });
    const nowhere = await post("/row/duplicate", { address: "/nowhere/", stamp: "s", row: 0 });
    expect(nowhere.status).toBe(400);
  });
});
