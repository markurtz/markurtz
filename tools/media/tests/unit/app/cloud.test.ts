// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's cloud jobs through its API: each previewed, kept under an id, and run as previewed.
// On a scratch copy of the site, with a local host and client bucket.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { KEEP_PREVIEWS } from "../../../src/app/edits.ts";
import { Jobs, type News } from "../../../src/app/jobs.ts";
import { filledOf } from "../../../src/app/cloud.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../src/app/server.ts";
import { galleryReader } from "../../../src/app/status.ts";
import { readRecord } from "../../../src/catalog/records.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { probe } from "../../../src/sync/make/video.ts";
import { EMPTY, type Local, saveLocal } from "../../../src/app/albums/local.ts";
import { photo, scratch, type Tags } from "../../helpers/media.ts";
import { siteCopy } from "../../helpers/site.ts";

/** An album the whole test library is attached to, so the app reads it. */
const WHOLE = "studio/albums/library";

const KEY = "launch-key";
const PORT = 5199;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

let lib = "";
let local = "";
let ctx: AppContext;

/** Attaches folders to items in the local settings, as the album column does. */
const attach = (...pairs: [string, string][]): void => {
  const albums: Local["albums"] = {};
  for (const [folder, item] of pairs) albums[item] = [{ path: folder, skip: [] }];
  saveLocal({ ...EMPTY, albums: { [WHOLE]: [{ path: lib, skip: [] }], ...albums } }, local);
};
let news: News[];
let forgot: number;

/** A picture's facts as a good export has them. */
const good = (when: string, extra: Tags = {}): Tags => ({
  "ExifIFD:DateTimeOriginal": when,
  "ExifIFD:OffsetTimeOriginal": "-03:00",
  "XMP-photoshop:City": "Ushuaia",
  "XMP-photoshop:Country": "Argentina",
  "XMP-iptcCore:CountryCode": "AR",
  "XMP-iptcCore:AltTextAccessibility": "A penguin",
  "XMP-xmp:Rating": 4,
  ...extra,
});

beforeEach(() => {
  vi.stubEnv("MEDIA_SITE", siteCopy());
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", scratch());
  vi.stubEnv("CI", "");
  const d = scratch();
  lib = join(d, "pics");
  mkdirSync(lib);
  local = join(d, "settings.yaml");
  saveLocal({ ...EMPTY, albums: { [WHOLE]: [{ path: lib, skip: [] }] } }, local);
  news = [];
  forgot = 0;
  const jobs = new Jobs();
  jobs.listen((n) => news.push(n));
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs,
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
    forgetGalleries: () => {
      forgot += 1;
    },
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Calls the API as the page does; the JSON answer, or the error's words. */
const call = async <T = Record<string, unknown>>(
  app: ReturnType<typeof appOf>,
  path: string,
  body?: unknown,
): Promise<T> => {
  const res = await app.request(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(json.error);
  return json;
};

/** A folder of pictures for the album. */
const trip = async (): Promise<string> => {
  const d = join(lib, "2024-12 Antarctica");
  mkdirSync(d);
  await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
  await photo(d, "b.jpg", good("2024:12:28 10:00:00"), { color: "#222222" });
  return d;
};

interface Preview {
  id: string;
  title: string;
  dev: boolean;
}

/** Sends a folder to its album through the album's Sync. */
const sync = async (app: ReturnType<typeof appOf>, album: string): Promise<void> => {
  const shown = await call<Preview>(app, "/album-sync/preview", { album });
  await call(app, `/cloud/${shown.id}/run`, {});
};

describe("an item's files", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("are changed and trimmed, each as previewed, and its page shows its history", async () => {
    const app = appOf(ctx);
    const d = await trip();
    attach([d, ANT]);
    const made = await call<Preview>(app, "/albums/new", {
      kind: "album",
      title: "Antarctica",
      folders: [{ path: d }],
    });
    await call(app, `/cloud/${made.id}/run`, {});
    await sync(app, ANT);

    const set = await call<Preview & { changed: { written: boolean } }>(app, "/items/set", {
      path: ANT,
      set: { cover: 2 },
    });
    expect(set.changed.written).toBe(false);
    await call(app, `/cloud/${set.id}/run`, {});
    expect(readRecord(ANT)?.cover).toBe(2);

    const fill = await call<Preview>(app, "/hosts/fill", { path: ANT });
    expect(fill.title).toBe(`Fill in ${ANT}`);
    await call(app, `/cloud/${fill.id}/run`, {});

    const trim = await call<Preview & { removed: { removed: number[] } }>(
      app,
      "/items/remove-files",
      { path: ANT, names: ["a.jpg"] },
    );
    expect(trim.title).toBe(`Remove a.jpg from ${ANT}`);
    expect(trim.removed.removed).toEqual([1]);
    await call(app, `/cloud/${trim.id}/run`, {});
    expect(readRecord(ANT)?.files.map((f) => f.name)).toEqual(["b.jpg"]);
    expect(forgot).toBeGreaterThan(0);
    expect(
      (
        await call<Preview>(app, "/items/remove-files", {
          path: ANT,
          names: ["b.jpg", "x.jpg"],
        }).catch((e: Error) => ({ id: "", title: e.message }))
      ).title,
    ).toContain("x.jpg");

    const item = await call<{ item: { path: string }; history: unknown[] }>(
      app,
      `/item?path=${ANT}`,
    );
    expect(item.item.path).toBe(ANT);
    expect(item.history.length).toBeGreaterThan(0);
  });

  test("of a client gallery are checked and trimmed", async () => {
    const app = appOf(ctx);
    const d = join(lib, "Lee party");
    mkdirSync(d);
    attach([d, LEE]);
    await photo(d, "p1.jpg", good("2026:06:14 18:00:00"), { color: "#111111" });
    await photo(d, "p2.jpg", good("2026:06:14 19:00:00"), { color: "#222222" });
    await sync(app, LEE);
    const check = await call<Preview & { check: { checked: number; strays: string[] } }>(
      app,
      "/hosts/check",
      { path: LEE },
    );
    expect(check.check).toMatchObject({ checked: 2, strays: [] });
    await call(app, `/cloud/${check.id}/run`, {});
    const trim = await call<Preview>(app, "/items/remove-files", { path: LEE, names: ["p1.jpg"] });
    await call(app, `/cloud/${trim.id}/run`, {});
  });
});

describe("previews", { tags: ["smoke"] }, () => {
  test("of a fill list each note to confirm", () => {
    expect(
      filledOf({
        items: [{ path: ANT, added: ["01 a.jpg: pin", "02 b.jpg: license"] }],
        written: false,
      }),
    ).toEqual([`${ANT} 01 a.jpg: pin`, `${ANT} 02 b.jpg: license`]);
  });

  test("are kept until there are too many, oldest going first", async () => {
    const app = appOf(ctx);
    const ask = () => call<Preview>(app, "/hosts/clean", {});
    const first = await ask();
    for (let i = 0; i < KEEP_PREVIEWS; i += 1)
      // oxlint-disable-next-line no-await-in-loop -- one preview after another, in order
      await ask();
    await expect(call(app, `/cloud/${first.id}/run`, {})).rejects.toThrow("that preview is gone");
  });
});

describe("previews run once, where they looked", { tags: ["smoke"] }, () => {
  test("a preview keeps its host when the switch flips, and runs once", async () => {
    const mode = { dev: false };
    ctx = { ...ctx, mode, jobs: new Jobs(() => ({ dev: mode.dev })) };
    const app = appOf(ctx);
    const shown = await call<Preview>(app, "/hosts/clean", {});
    expect(shown.dev).toBe(false);
    // Dev on now refuses a new clean-up, but this one was shown on production and runs there.
    mode.dev = true;
    await expect(call(app, "/hosts/clean", {})).rejects.toThrow("has no dev host");
    const [one, two] = await Promise.allSettled([
      call(app, `/cloud/${shown.id}/run`, {}),
      call(app, `/cloud/${shown.id}/run`, {}),
    ]);
    expect([one.status, two.status].toSorted()).toEqual(["fulfilled", "rejected"]);
  });
});

describe("an item's page", { tags: ["smoke"] }, () => {
  test("names an item that isn't one", async () => {
    const app = appOf(ctx);
    await expect(call(app, "/item?path=studio/albums/none")).rejects.toThrow("studio/albums/none");
  });
});

describe("the hosts", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("are checked, cleaned and filled in, each as previewed", async () => {
    const app = appOf(ctx);
    const check = await call<Preview & { check: { host: string } }>(app, "/hosts/check", {});
    expect(check.title).toBe("Check the host");
    const clean = await call<Preview & { cleaned: { old: string[] } }>(app, "/hosts/clean", {});
    expect(clean.title).toBe("Clean up the host");
    await call(app, `/cloud/${clean.id}/run`, {});
    const fill = await call<Preview & { filled: { items: unknown[] } }>(app, "/hosts/fill", {});
    expect(fill.title).toBe("Fill in every item");
    await call(app, `/cloud/${fill.id}/run`, {});
    expect(
      (
        await call<Preview>(app, "/hosts/fill", { path: ANT }).catch((e: Error) => ({
          id: "",
          title: e.message,
        }))
      ).title,
    ).toBeTruthy();
  });
});
