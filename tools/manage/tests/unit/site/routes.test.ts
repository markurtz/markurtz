// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel's routes behind the tool's guard: the page an address shows, every page, and writes
// at once, refused with 409 and the page as it is now when the file changed since it was read, and
// whether the site still draws a page.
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
