// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's cloud jobs through its API: each previewed, kept under an id, and run as previewed.
// On a scratch copy of the site, with a local host and client bucket.
import { mkdirSync, writeFileSync } from "node:fs";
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
import { SETTINGS_FILE } from "../../../src/sync/settings.ts";
import { photo, scratch, type Tags } from "../../helpers/media.ts";
import { siteCopy } from "../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5199;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

let lib = "";
let ctx: AppContext;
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
  const env = join(d, ".env");
  writeFileSync(env, `MEDIA_LIBRARY="${lib}"\n`);
  news = [];
  forgot = 0;
  const jobs = new Jobs();
  jobs.listen((n) => news.push(n));
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    envFile: env,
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

describe("sending", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("previews, then sends what it showed, and lists the records awaiting a deploy", async () => {
    const app = appOf(ctx);
    const d = await trip();
    // No settings file: the run makes the folder's album.
    const shown = await call<
      Preview & { plan: { host: string; items: Record<string, unknown>[] } }
    >(app, "/sync/preview", { paths: [d] });
    expect(shown.title).toBe(`Send ${d}`);
    expect(shown.plan.items).toHaveLength(1);
    expect(shown.plan.items[0]).toMatchObject({
      kind: "item",
      path: ANT,
      makes: ANT,
      counts: { new: 2 },
    });
    expect(shown.plan.items[0]).not.toHaveProperty("diff");
    expect(readRecord(ANT)?.files ?? []).toHaveLength(0);

    const sent = await call<{ done: { path: string; sent: number }[] }>(
      app,
      `/cloud/${shown.id}/run`,
      {},
    );
    expect(sent.done[0]).toMatchObject({ path: ANT, sent: 2 });
    expect(readRecord(ANT)?.files).toHaveLength(2);
    expect(forgot).toBe(1);
    expect(news).toContainEqual({ type: "changed", folder: d });
    expect(await call(app, "/awaiting")).toEqual([ANT]);
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow("that preview is gone");

    const item = await call<{ item: { path: string }; history: unknown[] }>(
      app,
      `/item?path=${ANT}`,
    );
    expect(item.item.path).toBe(ANT);
    expect(item.history.length).toBeGreaterThan(0);
  });

  test("refuses a send when a file changed since the preview, and folders outside the library", async () => {
    const app = appOf(ctx);
    const d = await trip();
    const shown = await call<Preview>(app, "/sync/preview", { paths: [d] });
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#999999" });
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow(
      "changed since the preview",
    );
    await expect(call(app, "/sync/preview", { paths: [scratch()] })).rejects.toThrow(
      "is not in the library",
    );
    const two = await call<Preview>(app, "/sync/preview", { paths: [d, join(d, "a.jpg")] });
    expect(two.title).toBe("Send 2 folders");
  });
});

describe("items", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("are made, changed, switched, trimmed and deleted, each as previewed", async () => {
    const app = appOf(ctx);
    const d = await trip();
    const made = await call<Preview & { made: { path: string; made: boolean } }>(
      app,
      "/items/new",
      { kind: "album", from: d, title: "Ice", draft: true },
    );
    expect(made.title).toBe("New album: Ice");
    expect(made.made).toMatchObject({ path: "studio/albums/ice", made: false });
    const done = await call<{ done: { made: boolean } }>(app, `/cloud/${made.id}/run`, {});
    expect(done.done.made).toBe(true);
    await expect(call(app, "/items/new", { kind: "album", name: "x" })).rejects.toThrow(
      "needs the folder",
    );

    writeFileSync(join(d, SETTINGS_FILE), "to:\n  - item: studio/albums/ice\n");
    const shown = await call<Preview>(app, "/sync/preview", { paths: [d] });
    await call(app, `/cloud/${shown.id}/run`, {});

    const set = await call<Preview & { changed: { written: boolean } }>(app, "/items/set", {
      path: "studio/albums/ice",
      set: { cover: 2 },
    });
    expect(set.changed.written).toBe(false);
    await call(app, `/cloud/${set.id}/run`, {});
    expect(readRecord("studio/albums/ice")?.cover).toBe(2);

    const fill = await call<Preview>(app, "/hosts/fill", { path: "studio/albums/ice" });
    expect(fill.title).toBe("Fill in studio/albums/ice");
    await call(app, `/cloud/${fill.id}/run`, {});

    const live = await call<Preview>(app, "/items/switch", {
      path: "studio/albums/ice",
      draft: false,
    });
    expect(live.title).toBe("Put live studio/albums/ice");
    await call(app, `/cloud/${live.id}/run`, {});
    expect(readRecord("studio/albums/ice")?.draft).toBeUndefined();
    const back = await call<Preview>(app, "/items/switch", {
      path: "studio/albums/ice",
      draft: true,
      numbers: [1],
    });
    expect(back.title).toBe("Make a draft of studio/albums/ice");

    const trim = await call<Preview & { removed: { removed: number[] } }>(
      app,
      "/items/remove-files",
      { path: "studio/albums/ice", names: ["a.jpg"] },
    );
    expect(trim.title).toBe("Remove a.jpg from studio/albums/ice");
    expect(trim.removed.removed).toEqual([1]);
    await call(app, `/cloud/${trim.id}/run`, {});
    expect(readRecord("studio/albums/ice")?.files.map((f) => f.name)).toEqual(["b.jpg"]);
    expect(
      (
        await call<Preview>(app, "/items/remove-files", {
          path: "studio/albums/ice",
          names: ["b.jpg", "x.jpg"],
        }).catch((e: Error) => ({ id: "", title: e.message }))
      ).title,
    ).toContain("x.jpg");

    const gone = await call<Preview & { removed: { files: string[] } }>(app, "/items/remove", {
      path: "studio/albums/ice",
    });
    expect(gone.removed.files.length).toBeGreaterThan(0);
    await expect(call(app, `/cloud/${gone.id}/run`, { typed: "ice" })).rejects.toThrow(
      "type studio/albums/ice to delete it",
    );
    await call(app, `/cloud/${gone.id}/run`, { typed: "studio/albums/ice" });
    expect(readRecord("studio/albums/ice")).toBeUndefined();
  });
});

describe("client galleries", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("get links, lose photos, and are checked and deleted", async () => {
    const app = appOf(ctx);
    const d = join(lib, "Lee party");
    mkdirSync(d);
    writeFileSync(join(d, SETTINGS_FILE), `to:\n  - item: ${LEE}\n`);
    await photo(d, "p1.jpg", good("2026:06:14 18:00:00"), { color: "#111111" });
    await photo(d, "p2.jpg", good("2026:06:14 19:00:00"), { color: "#222222" });
    const shown = await call<Preview & { plan: { items: Record<string, unknown>[] } }>(
      app,
      "/sync/preview",
      { paths: [d] },
    );
    expect(shown.plan.items[0]).toMatchObject({ kind: "gallery", path: LEE, todo: true });
    await call(app, `/cloud/${shown.id}/run`, {});
    expect(await call(app, "/awaiting")).toEqual([]);

    const link = await call<Preview & { link: { id: string } }>(app, "/links/new", {
      path: LEE,
      download: true,
      days: 7,
      note: "for Lee",
    });
    expect(link.link.id).toBe("");
    const made = await call<{ done: { id: string; url: string } }>(
      app,
      `/cloud/${link.id}/run`,
      {},
    );
    expect(made.done.url).toContain("#");
    const links = await call<{ id: string; state: string }[]>(app, `/links?path=${LEE}`);
    expect(links).toMatchObject([{ id: made.done.id, state: "live" }]);
    await expect(call(app, "/links/revoke", { path: LEE, id: "abcdefghijklmnop" })).rejects.toThrow(
      `${LEE} has no link abcdefghijklmnop`,
    );
    const revoke = await call<Preview & { link: { note: string } }>(app, "/links/revoke", {
      path: LEE,
      id: made.done.id,
    });
    expect(revoke).toMatchObject({ title: `Revoke a link to ${LEE}`, link: { note: "for Lee" } });
    await call(app, `/cloud/${revoke.id}/run`, {});
    expect((await call<{ state: string }[]>(app, "/links"))[0]?.state).toBe("revoked");

    const check = await call<Preview & { check: { checked: number; strays: string[] } }>(
      app,
      "/hosts/check",
      { path: LEE },
    );
    expect(check.check).toMatchObject({ checked: 2, strays: [] });
    await call(app, `/cloud/${check.id}/run`, {});

    const trim = await call<Preview>(app, "/items/remove-files", { path: LEE, names: ["p1.jpg"] });
    await call(app, `/cloud/${trim.id}/run`, {});
    const gone = await call<Preview>(app, "/items/remove", { path: LEE });
    await call(app, `/cloud/${gone.id}/run`, { typed: LEE });
    expect(forgot).toBe(3);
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
    const ask = () => call<Preview>(app, "/folders/settings", { folder: lib, to: [] });
    const first = await ask();
    for (let i = 0; i < KEEP_PREVIEWS; i += 1)
      // oxlint-disable-next-line no-await-in-loop -- one preview after another, in order
      await ask();
    await expect(call(app, `/cloud/${first.id}/run`, {})).rejects.toThrow("that preview is gone");
  });
});

describe("previews run once, where they looked", { tags: ["smoke"] }, () => {
  test("a preview keeps its host when the switch flips, and runs once", async () => {
    const mode = { dev: true };
    ctx = { ...ctx, mode, jobs: new Jobs(() => ({ dev: mode.dev })) };
    const app = appOf(ctx);
    const d = join(lib, "Lee party");
    mkdirSync(d);
    const shown = await call<Preview>(app, "/folders/settings", {
      folder: d,
      to: [{ item: LEE }],
    });
    expect(shown.dev).toBe(true);
    mode.dev = false;
    const [one, two] = await Promise.allSettled([
      call(app, `/cloud/${shown.id}/run`, {}),
      call(app, `/cloud/${shown.id}/run`, {}),
    ]);
    expect([one.status, two.status].toSorted()).toEqual(["fulfilled", "rejected"]);
  });

  test("a run that fails can be tried again", async () => {
    const app = appOf(ctx);
    const d = await trip();
    const shown = await call<Preview>(app, "/sync/preview", { paths: [d] });
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#999999" });
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow("changed since");
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow("changed since");
  });
});

describe("folder settings and kinds", { tags: ["smoke"] }, () => {
  test("are read, previewed and written, keeping the skip list", async () => {
    const app = appOf(ctx);
    const d = join(lib, "Trip");
    mkdirSync(d);
    expect(await call(app, `/folders/settings?folder=${encodeURIComponent(d)}`)).toEqual({
      own: null,
      covering: null,
    });
    writeFileSync(join(d, SETTINGS_FILE), "skip:\n  - drafts\n");
    const shown = await call<Preview & { settings: { before: unknown; after: unknown } }>(
      app,
      "/folders/settings",
      { folder: d, to: [{ item: ANT, select: "4+ stars" }] },
    );
    expect(shown.title).toBe(`Settings for ${d}`);
    expect(shown.settings).toEqual({
      before: { to: [], skip: ["drafts"] },
      after: { to: [{ item: ANT, select: "4+ stars" }], skip: ["drafts"] },
    });
    // Edited by hand since the preview: the stale preview refuses rather than overwrite it.
    writeFileSync(join(d, SETTINGS_FILE), "skip:\n  - drafts\n  - raw\n");
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow(
      "changed since the preview",
    );
    writeFileSync(join(d, SETTINGS_FILE), "skip:\n  - drafts\n");
    await call(app, `/cloud/${shown.id}/run`, {});
    expect(news).toContainEqual({ type: "changed", folder: d });
    expect(
      await call<{ own: unknown }>(app, `/folders/settings?folder=${encodeURIComponent(d)}`),
    ).toMatchObject({ own: { to: [{ item: ANT }], skip: ["drafts"] } });
    await expect(
      call(app, "/folders/settings", { folder: d, to: [{ item: ANT, select: "lots" }] }),
    ).rejects.toThrow("not a rule");
    expect(await call(app, "/items/kinds")).toContain("album");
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
