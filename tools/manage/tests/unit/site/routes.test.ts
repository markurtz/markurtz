// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel's routes behind the tool's guard: the page an address shows, every page, and writes
// at once, refused with 409 and the page as it is now when the file changed since it was read, and
// whether the site still draws a page.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import { readLocal } from "../../../src/app/albums/local.ts";
import { CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { waitingFile } from "../../../src/app/cloud-edit/waiting.ts";
import { historyFile } from "../../../src/app/history/log.ts";
import { Jobs } from "../../../src/app/jobs.ts";
import { appOf, KEY_COOKIE } from "../../../src/app/server.ts";
import { galleryReader } from "../../../src/app/status.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { stampOf } from "../../../src/site/files.ts";
import { InputError } from "../../../src/shared/job.ts";
import * as stage from "../../../src/site/stage.ts";
import { probe } from "../../../src/sync/make/video.ts";
import { picture, scratch } from "../../helpers/media.ts";
import { EMPTY, saveLocal } from "../../helpers/settings.ts";

vi.mock("../../../src/site/stage.ts", async (real) => ({
  ...(await real<typeof stage>()),
  stageFile: vi.fn<typeof stage.stageFile>(),
}));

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
  vi.stubEnv("MANAGE_SITE", site);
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
/** The saves in History, oldest first: each one's page folder and what it says. */
const said = async (): Promise<(string | undefined)[][]> =>
  ((await (await call("/activity")).json()) as { kind: string; folder?: string; what: string }[])
    .filter((h) => h.kind === "save")
    .map((h) => [h.folder, h.what])
    .toReversed();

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

/** A dev server where every page fails. */
const checkPage = async (address: string) => ({ ok: false as const, problem: `${address} fails` });

/** Writes the page as the panel does. */
const put = (body: unknown) => call("/page", { method: "PUT", body: JSON.stringify(body) });

describe("the panel's routes", { tags: ["smoke"] }, () => {
  test("read the page an address shows, and every page", async () => {
    const page = await call(`/page?address=${encodeURIComponent("/about/")}`);
    expect(await page.json()).toMatchObject({ title: "About", stamp: stampOf(ABOUT) });
    const none = await call("/page?address=%2Fnowhere%2F");
    expect(await none.json()).toEqual({ address: "/nowhere/" });
    expect(await (await call("/pages")).json()).toEqual([
      { address: "/about/", title: "About", kind: "about" },
    ]);
    expect((await call("/page")).status).toBe(400);
    // No Toolkit page here: it keeps no names.
    expect(await (await call("/names")).json()).toEqual({ toolkit: [], pictures: [] });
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

  test("say whether the site draws a page: from its dev server, else as drawn", async () => {
    expect(await (await call("/check?address=%2Fabout%2F")).json()).toEqual({ ok: true });
    expect((await call("/check")).status).toBe(400);
    app = appOf({
      key: KEY,
      port: PORT,
      mode: { dev: false },
      localFile: join(site, "settings.yaml"),
      jobs: new Jobs(() => ({ dev: false })),
      scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
      checkPage,
    });
    expect(await (await call("/check?address=%2Fabout%2F")).json()).toEqual({
      ok: false,
      problem: "/about/ fails",
    });
  });
});

/** Writes a file of the content folder. */
const at = (file: string, text: string): void => {
  mkdirSync(join(site, "src/content", file, ".."), { recursive: true });
  writeFileSync(join(site, "src/content", file), text);
};

/** A content folder with a recipe list, two recipes, one using the other, and the settings. */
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
    expect(await json(call("/new?kind=recipe"))).toMatchObject({ asks: ["servings"] });
    expect((await call("/life?address=%2Fnowhere%2F")).status).toBe(400);
  });

  test("read what a new album's folder holds, or say there is no such folder", async () => {
    const dir = scratch();
    await picture(dir, "a.jpg", {
      "ExifIFD:DateTimeOriginal": "2025:01:04 10:00:00",
      "IFD0:Model": "Canon EOS R8",
    });
    expect(await json(post("/new/folder", { path: dir }))).toMatchObject({
      found: { files: 1, first: "2025-01-04 10:00:00" },
      facts: { date: "2025-01-04", camera: expect.stringContaining("EOS R8") },
    });
    expect((await post("/new/folder", { path: join(dir, "gone") })).status).toBe(400);
    // A file is no folder: refused before it is walked as one.
    const named = await post("/new/folder", { path: join(dir, "a.jpg") });
    expect(named.status).toBe(400);
    expect(await named.json()).toMatchObject({ error: `no folder at ${join(dir, "a.jpg")}` });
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
    // The copy is a line in History; the one refused is not.
    expect(await said()).toEqual([["lab/recipes", "Row 1 copied"]]);
  });

  test("rename and delete after their plans, and refuse a plan a file changed under", async () => {
    recipes();
    // Its folders on this machine, the edits waiting for them and its history.
    const settings = join(site, "settings.yaml");
    const pics = scratch();
    saveLocal({ ...EMPTY, albums: { "lab/recipes/rolls": [{ path: pics }] } }, settings);
    mkdirSync(join(site, "history"), { recursive: true });
    writeFileSync(waitingFile(settings, "lab/recipes/rolls"), "[]\n");
    writeFileSync(historyFile(settings, "lab/recipes/rolls"), "");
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
    expect(await said()).toEqual([["lab/recipes/buns", "Renamed from rolls"]]);
    // What this machine keeps for the page goes with it to its new address.
    expect(readLocal(settings).albums).toEqual({ "lab/recipes/buns": [{ path: pics }] });
    expect(existsSync(waitingFile(settings, "lab/recipes/buns"))).toBe(true);
    expect(existsSync(historyFile(settings, "lab/recipes/buns"))).toBe(true);
    expect(existsSync(waitingFile(settings, "lab/recipes/rolls"))).toBe(false);
    const gone = (await json(call("/delete?address=%2Flab%2Frecipes%2Fbuns%2F"))) as {
      stamp: string;
    };
    expect((await post("/delete", { address: "/lab/recipes/buns/", stamp: "old" })).status).toBe(
      409,
    );
    expect(
      await json(post("/delete", { address: "/lab/recipes/buns/", stamp: gone.stamp })),
    ).toMatchObject({ next: "/lab/recipes/" });
    // A page this machine keeps nothing for is renamed with no settings written.
    const chili = (await json(call("/rename?address=%2Flab%2Frecipes%2Fchili%2F&slug=stew"))) as {
      stamp: string;
    };
    await post("/rename", { address: "/lab/recipes/chili/", slug: "stew", stamp: chili.stamp });
    expect(readLocal(settings).albums).toEqual({});
    // Deleted, its folders are attached to nothing and no edit waits for it; its history stays.
    expect(readLocal(settings).albums).toEqual({});
    expect(existsSync(waitingFile(settings, "lab/recipes/buns"))).toBe(false);
    expect(existsSync(historyFile(settings, "lab/recipes/buns"))).toBe(true);
  });

  test("a plan or a row copy refused for another reason says why", async () => {
    recipes();
    const own = await post("/rename", { address: "/lab/recipes/", slug: "x", stamp: "s" });
    expect(own.status).toBe(400);
    expect(await own.json()).toMatchObject({ error: expect.stringMatching(/site's own/) });
    const nowhere = await post("/row/duplicate", { address: "/nowhere/", stamp: "s", row: 0 });
    expect(nowhere.status).toBe(400);
  });
});

/** A write of one weight into site.yaml. */
const sugar = (stamp: string) =>
  JSON.stringify({ stamp, edits: [{ path: ["weights", "sugar"], value: 200 }] });

describe("the settings and Cooklang routes", { tags: ["smoke"] }, () => {
  const SITE = "labels: {}\nweights:\n  flour: 120\n";
  const COOK = "Mix @flour{2%cups}.\n";

  beforeEach(() => {
    writeFileSync(join(site, "src/content/site.yaml"), SITE);
    mkdirSync(join(site, "src/content/lab/recipes/biscuits"), { recursive: true });
    writeFileSync(join(site, "src/content/lab/recipes/biscuits/page.yaml"), "title: Biscuits\n");
    writeFileSync(join(site, "src/content/lab/recipes/biscuits/recipe.cook"), COOK);
  });

  test("read and write site.yaml over the version read", async () => {
    expect(await (await call("/settings")).json()).toEqual({
      raw: { labels: {}, weights: { flour: 120 } },
      stamp: stampOf(SITE),
    });
    const wrote = await call("/settings", { method: "PUT", body: sugar(stampOf(SITE)) });
    expect(wrote.status).toBe(200);
    expect(await wrote.json()).toMatchObject({ raw: { weights: { flour: 120, sugar: 200 } } });
    const stale = await call("/settings", { method: "PUT", body: sugar(stampOf(SITE)) });
    expect(stale.status).toBe(409);
    // A line in History for the write, of no page; none for the one refused.
    expect(await said()).toEqual([[undefined, "Site settings: weights › sugar"]]);
    expect(await stale.json()).toMatchObject({
      error: "site.yaml changed since the panel read it",
      settings: { raw: { weights: { sugar: 200 } } },
    });
    const bad = await call("/settings", {
      method: "PUT",
      body: JSON.stringify({ stamp: "x", edits: [] }),
    });
    expect(bad.status).toBe(400);
    const now = (await (await call("/settings")).json()) as { stamp: string };
    const nowhere = await call("/settings", {
      method: "PUT",
      body: JSON.stringify({ stamp: now.stamp, edits: [{ path: ["title", "x"], value: 1 }] }),
    });
    expect(nowhere.status).toBe(400);
    expect(await nowhere.json()).toEqual({ error: "site.yaml has no place for title.x" });
  });

  test("read and write a page's Cooklang over the version read", async () => {
    const address = "/lab/recipes/biscuits/";
    const read = await call(`/cook?address=${encodeURIComponent(address)}`);
    expect(await read.json()).toMatchObject({ which: "recipe", text: COOK, stamp: stampOf(COOK) });
    // A recipe keeps its facts at the top, as the site reads them.
    const BAKE = "---\nservings: 4\n---\n\nBake.";
    const body = (stamp: string) => JSON.stringify({ address, stamp, text: BAKE });
    const wrote = await call("/cook", { method: "PUT", body: body(stampOf(COOK)) });
    expect(await wrote.json()).toMatchObject({ text: `${BAKE}\n` });
    const stale = await call("/cook", { method: "PUT", body: body(stampOf(COOK)) });
    expect(stale.status).toBe(409);
    expect(await said()).toEqual([["lab/recipes/biscuits", "Recipe"]]);
    expect(await stale.json()).toMatchObject({
      error: "lab/recipes/biscuits/recipe.cook changed since the panel read it",
      cook: { text: `${BAKE}\n` },
    });
    const about = await call("/cook", {
      method: "PUT",
      body: JSON.stringify({ address: "/about/", stamp: "x", text: "" }),
    });
    expect(about.status).toBe(400);
    expect((await call("/cook")).status).toBe(400);
  });
});

describe("the labels routes", { tags: ["smoke"] }, () => {
  const SITE = "labels:\n  software:\n    kind: [library, tool]\n";

  beforeEach(() => {
    writeFileSync(join(site, "src/content/site.yaml"), SITE);
    mkdirSync(join(site, "src/content/professional/software/a"), { recursive: true });
    writeFileSync(
      join(site, "src/content/professional/software/a/page.yaml"),
      "title: A\nfacts:\n  kind: tool\n",
    );
  });

  test("list the labels with their pages, and rename one across them over the version read", async () => {
    const read = (await (await call("/labels")).json()) as { stamp: string };
    expect(read).toMatchObject({
      lists: [
        {
          list: "software.kind",
          values: [{ value: "library" }, { value: "tool", pages: ["/professional/software/a/"] }],
        },
      ],
      stamp: stampOf(SITE),
    });
    const body = JSON.stringify({
      stamp: read.stamp,
      list: "software.kind",
      change: { from: "tool", to: "app" },
    });
    const wrote = await call("/labels", { method: "PUT", body });
    expect(await wrote.json()).toMatchObject({ changed: 1 });
    const stale = await call("/labels", { method: "PUT", body });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ labels: { lists: [{ list: "software.kind" }] } });
    expect(await said()).toEqual([[undefined, "Labels: software.kind"]]);
    const now = (await (await call("/labels")).json()) as { stamp: string };
    const used = await call("/labels", {
      method: "PUT",
      body: JSON.stringify({ stamp: now.stamp, list: "software.kind", change: { drop: "app" } }),
    });
    expect(used.status).toBe(400);
    expect(await used.json()).toEqual({ error: "app is on 1 page" });
  });
});

/** Sends a dropped picture as the panel does: the file as the body, its page and name in the address. */
const drop = (fields: { address?: string; file?: File }) => {
  const q = new URLSearchParams();
  if (fields.address !== undefined) q.set("address", fields.address);
  if (fields.file) q.set("name", fields.file.name);
  return app.request(`/api/site/stage?${q}`, {
    method: "POST",
    ...(fields.file ? { body: fields.file } : {}),
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "sec-fetch-site": "same-origin",
    },
  });
};

/** Sends a picture by this name for About. */
const sentAs = (name: string) => drop({ address: "/about/", file: new File(["x"], name) });

describe("what can't be read is refused, not a fault", { tags: ["smoke"] }, () => {
  test("a body that isn't JSON answers 400", async () => {
    const bad = await Promise.all(
      ["/page", "/labels"].map(async (path) => {
        const res = await call(path, { method: "PUT", body: "{not json" });
        return [path, res.status];
      }),
    );
    expect(bad).toEqual([
      ["/page", 400],
      ["/labels", 400],
    ]);
    const kind = await call("/entries?kinds=nothing");
    expect(kind.status).toBe(400);
    expect(await kind.json()).toEqual({ error: 'no kind "nothing"' });
  });
});

describe("the stage route", { tags: ["smoke"] }, () => {
  test("stages a dropped picture into the page's media, by the page's folder", async () => {
    vi.mocked(stage.stageFile).mockImplementationOnce(async (folder, file) => {
      expect(folder).toBe("about");
      expect(readFileSync(file, "utf8")).toBe("jpeg");
      expect(file).toMatch(/hall\.jpg$/u);
      return { n: 2, gaps: ["alt text"] };
    });
    const res = await drop({ address: "/about/", file: new File(["jpeg"], "hall.jpg") });
    expect(await res.json()).toEqual({ n: 2, gaps: ["alt text"] });
  });

  test("says why a picture can't go in the person's words", async () => {
    vi.mocked(stage.stageFile)
      .mockRejectedValueOnce(
        new InputError("/tmp/manage-drop-x1/fake.jpg: exiftool found no pixels to fingerprint"),
      )
      .mockRejectedValueOnce(
        new InputError("/tmp/manage-drop-x2/a.pdf can't go on professional/speaking/a"),
      )
      .mockRejectedValueOnce(new Error("disk"));
    expect(await (await sentAs("fake.jpg")).json()).toEqual({
      error: "fake.jpg isn't a picture the site can show: it could not be read as one.",
    });
    expect(await (await sentAs("a.pdf")).json()).toEqual({
      error: "a.pdf can't go on professional/speaking/a",
    });
    expect((await sentAs("b.jpg")).status).toBe(500);
  });

  test("is refused with no file, no name, or for an address with no page", async () => {
    expect((await drop({ address: "/about/" })).status).toBe(400);
    expect((await drop({ address: "/about/", file: new File(["x"], "..") })).status).toBe(400);
    expect((await drop({ file: new File(["x"], "a.jpg") })).status).toBe(400);
    expect((await drop({ address: "/nowhere/", file: new File(["x"], "a.jpg") })).status).toBe(400);
  });
});
