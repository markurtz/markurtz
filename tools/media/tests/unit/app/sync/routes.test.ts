// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The album column's routes through the app: an album's Sync in four lists and its run, making,
// renaming, switching, changing and deleting albums, a gallery's links, and the records awaiting
// a deploy. On a scratch copy of the site, with a local host and client bucket.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EMPTY, type Local, readLocal, saveLocal } from "../../../../src/app/albums/local.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs, type News } from "../../../../src/app/jobs.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { readRecord } from "../../../../src/catalog/records.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { photo, scratch, type Tags } from "../../../helpers/media.ts";
import { siteCopy } from "../../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5199;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

let lib = "";
let local = "";
let ctx: AppContext;
let news: News[];
let forgot: number;

/** Sets the local settings: each album's folders, and the Local only ones. */
const settle = (albums: Local["albums"], loose: string[] = []): void =>
  saveLocal({ ...EMPTY, albums, loose }, local);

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
  settle({});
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

/** A folder of two pictures, named. */
const folder = async (name: string, where = lib): Promise<string> => {
  const d = join(where, name);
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

interface Line {
  name: string;
  file?: string;
  outcome: string;
}

interface SyncPreview extends Preview {
  sync: {
    album: string;
    send: Line[];
    update: Line[];
    remove: Line[];
    writeBack: Line[];
    parts: Record<string, unknown>[];
    offline: string[];
  };
}

/** Makes the trip's album, with its folder attached. */
const makeTrip = async (app: ReturnType<typeof appOf>, d: string): Promise<void> => {
  const made = await call<Preview & { made: { path: string } }>(app, "/albums/new", {
    kind: "album",
    title: "Antarctica",
    folders: [{ path: d }],
  });
  await call(app, `/cloud/${made.id}/run`, {});
};

describe("an album's Sync", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("sends its folder's pictures, as its four lists showed them", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    settle({}, [d]);
    await makeTrip(app, d);
    expect(readLocal(local)).toMatchObject({ albums: { [ANT]: [{ path: d }] }, loose: [] });
    expect(await call(app, "/awaiting")).toEqual([ANT]);

    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.title).toBe("Sync antarctica");
    expect(shown.sync.send.map((l) => [l.name, l.outcome, l.file])).toEqual([
      ["a.jpg", "new", join(d, "a.jpg")],
      ["b.jpg", "new", join(d, "b.jpg")],
    ]);
    expect(shown.sync).toMatchObject({ update: [], remove: [], writeBack: [], offline: [] });
    expect(shown.sync.parts[0]).toMatchObject({ kind: "item", path: ANT, folder: d });
    expect(shown.sync.parts[0]).not.toHaveProperty("diff");

    const done = await call<{ done: { sent: { path: string; sent: number }[] } }>(
      app,
      `/cloud/${shown.id}/run`,
      {},
    );
    expect(done.done.sent[0]).toMatchObject({ path: ANT, sent: 2 });
    expect(readRecord(ANT)?.files.map((f) => f.name)).toEqual(["a.jpg", "b.jpg"]);
    expect(news).toContainEqual({ type: "changed", folder: d });
    expect(news).toContainEqual({ type: "library" });
    expect(forgot).toBeGreaterThan(0);
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow("that preview is gone");

    // Nothing changed: an empty preview.
    const again = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect([again.sync.send, again.sync.update, again.sync.remove]).toEqual([[], [], []]);
  });

  test("leaves out the pictures unticked, and keeps on the site the ones told to stay", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await makeTrip(app, d);
    const left = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      leave: [join(d, "b.jpg")],
      tagsMode: "keep",
      allowGaps: true,
    });
    expect(left.sync.send.map((l) => l.name)).toEqual(["a.jpg"]);
    await call(app, `/cloud/${left.id}/run`, {});
    const both = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    await call(app, `/cloud/${both.id}/run`, {});
    expect(readRecord(ANT)?.files).toHaveLength(2);

    // A rule that now leaves both out: both are leaving, and go by their exact names.
    settle({ [ANT]: [{ path: d, select: "5+ stars", skip: [] }] });
    const leaving = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(leaving.sync.remove.map((l) => [l.name, l.outcome])).toEqual([
      ["a.jpg", "leaving"],
      ["b.jpg", "leaving"],
    ]);
    const one = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      stay: ["b.jpg"],
    });
    expect(one.sync.remove.map((l) => l.name)).toEqual(["a.jpg"]);
    const ran = await call<{ done: { removed: { removed: number[] } } }>(
      app,
      `/cloud/${one.id}/run`,
      {},
    );
    expect(ran.done.removed.removed).toEqual([1]);
    expect(readRecord(ANT)?.files.map((f) => f.name)).toEqual(["b.jpg"]);
  });

  test("sends only what goes to the album: a nested folder that goes elsewhere stays out", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    const party = await folder("Party", d);
    const quiet = await folder("Quiet", d);
    settle({ [ANT]: [{ path: d, skip: [] }], [LEE]: [{ path: party, skip: [] }] }, [quiet]);
    await makeTrip(app, d).catch(() => undefined);
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync.send.map((l) => l.file)).toEqual([join(d, "a.jpg"), join(d, "b.jpg")]);

    const gallery = await call<SyncPreview>(app, "/album-sync/preview", { album: LEE });
    expect(gallery.sync.send.map((l) => l.file)).toEqual([
      join(party, "a.jpg"),
      join(party, "b.jpg"),
    ]);
    expect(gallery.sync.parts[0]).toMatchObject({ kind: "gallery", path: LEE });
    await call(app, `/cloud/${gallery.id}/run`, {});
    // A client gallery is live once sent: no record waits on a deploy.
    expect(await call(app, "/awaiting")).toEqual([ANT]);
  });

  test("says which folders are offline, and refuses what has no Sync", async () => {
    const app = appOf(ctx);
    const gone = join(lib, "Unplugged");
    settle({ [ANT]: [{ path: gone, skip: [] }] }, [lib]);
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync).toMatchObject({ offline: [gone], send: [], parts: [] });
    expect(shown.sync.remove).toEqual([]);
    await expect(call(app, "/album-sync/preview", { album: lib })).rejects.toThrow(
      "a Local only folder has no Sync",
    );
    await expect(call(app, "/album-sync/preview", { album: LEE })).rejects.toThrow(
      `${LEE} has no folder attached`,
    );
  });

  test("a run that fails can be tried again", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await makeTrip(app, d);
    const shown = await call<Preview>(app, "/album-sync/preview", { album: ANT });
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#999999" });
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow("changed since");
    await expect(call(app, `/cloud/${shown.id}/run`, {})).rejects.toThrow("changed since");
  });
});

describe("albums", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("are made, renamed, changed, switched and deleted, each as previewed", async () => {
    const app = appOf(ctx);
    expect(await call(app, "/albums/kinds")).toEqual(expect.arrayContaining(["gallery", "album"]));
    const d = await folder("Ice");
    settle({}, [d]);
    await expect(call(app, "/albums/new", { kind: "album", title: "Ice cave" })).rejects.toThrow(
      "needs the folder",
    );
    const made = await call<Preview & { made: { path: string; draft: boolean; made: unknown } }>(
      app,
      "/albums/new",
      { kind: "album", title: "Ice cave", draft: true, folders: [{ path: d }] },
    );
    expect(made.title).toBe("New album: Ice cave");
    expect(made.made).toMatchObject({ path: "studio/albums/ice-cave", draft: true });
    await call(app, `/cloud/${made.id}/run`, {});
    expect(readRecord("studio/albums/ice-cave")?.draft).toBe(true);
    await expect(call(app, "/albums/new", { kind: "album", title: " " })).rejects.toThrow(
      "give the new album a title",
    );

    expect(readLocal(local).albums).toEqual({ "studio/albums/ice-cave": [{ path: d, skip: [] }] });
    const renamed = await call<Preview & { changed: { path: string } }>(app, "/albums/rename", {
      id: "studio/albums/ice-cave",
      title: "Ice caves",
      name: "ice-caves",
    });
    expect(renamed.changed.path).toBe("studio/albums/ice-caves");
    await call(app, `/cloud/${renamed.id}/run`, {});
    expect(readLocal(local).albums).toEqual({ "studio/albums/ice-caves": [{ path: d, skip: [] }] });
    // A title alone keeps its address and its folders.
    const titled = await call<Preview>(app, "/albums/rename", {
      id: "studio/albums/ice-caves",
      title: "Caves",
      name: "ice-caves",
    });
    await call(app, `/cloud/${titled.id}/run`, {});
    expect(Object.keys(readLocal(local).albums)).toEqual(["studio/albums/ice-caves"]);

    const sync = await call<Preview>(app, "/album-sync/preview", {
      album: "studio/albums/ice-caves",
    });
    await call(app, `/cloud/${sync.id}/run`, {});
    const details = await call<Preview & { changed: { notes: string[] } }>(app, "/albums/details", {
      id: "studio/albums/ice-caves",
      set: { cover: 2, title: "", order: "name" },
    });
    expect(details.changed.notes).toEqual(["cover 02", "order by name"]);
    await call(app, `/cloud/${details.id}/run`, {});
    expect(readRecord("studio/albums/ice-caves")?.cover).toBe(2);

    const live = await call<Preview>(app, "/albums/switch", {
      id: "studio/albums/ice-caves",
      draft: false,
    });
    expect(live.title).toBe("Put live studio/albums/ice-caves");
    await call(app, `/cloud/${live.id}/run`, {});
    expect(readRecord("studio/albums/ice-caves")?.draft).toBeUndefined();
    const back = await call<Preview>(app, "/albums/switch", {
      id: "studio/albums/ice-caves",
      draft: true,
    });
    expect(back.title).toBe("Make a draft of studio/albums/ice-caves");

    const gone = await call<Preview & { deleted: { files: string[]; folders: string[] } }>(
      app,
      "/albums/delete",
      { id: "studio/albums/ice-caves" },
    );
    expect(gone.deleted.files.length).toBeGreaterThan(0);
    expect(gone.deleted.folders).toEqual([d]);
    await expect(call(app, `/cloud/${gone.id}/run`, { typed: "ice-caves" })).rejects.toThrow(
      "type studio/albums/ice-caves to delete it",
    );
    await call(app, `/cloud/${gone.id}/run`, { typed: "studio/albums/ice-caves" });
    expect(readRecord("studio/albums/ice-caves")).toBeUndefined();
    // Its folder is back to Local only, not lost.
    expect(readLocal(local)).toMatchObject({ albums: {}, loose: [d] });
    expect(await call(app, "/awaiting")).toEqual([]);
  });

  test("a client gallery is made in the settings, gets links, and is deleted with them", async () => {
    const app = appOf(ctx);
    const party = await folder("Lee party");
    settle({}, [party]);
    const made = await call<Preview & { made: { path: string; draft: boolean } }>(
      app,
      "/albums/new",
      { kind: "gallery", title: "Lee party", folders: [{ path: party, select: "3+ stars" }] },
    );
    expect(made.made).toMatchObject({ path: LEE, draft: false });
    expect(made.title).toBe("New client gallery: Lee party");
    await call(app, `/cloud/${made.id}/run`, {});
    expect(readLocal(local)).toMatchObject({
      albums: { [LEE]: [{ path: party, select: "3+ stars" }] },
      loose: [],
    });
    await expect(
      call(app, "/albums/new", { kind: "gallery", title: "x", name: "lee-party" }),
    ).rejects.toThrow(`${LEE} is taken`);
    await expect(call(app, "/albums/rename", { id: LEE, title: "Lee" })).rejects.toThrow(
      "a client gallery keeps its name",
    );
    await expect(call(app, "/albums/switch", { id: LEE, draft: true })).rejects.toThrow(
      "a client gallery is never on the site",
    );
    await expect(call(app, "/albums/details", { id: LEE, set: { title: "x" } })).rejects.toThrow(
      "gallery.yaml",
    );

    const sync = await call<Preview>(app, "/album-sync/preview", { album: LEE });
    await call(app, `/cloud/${sync.id}/run`, {});
    const link = await call<Preview & { link: { id: string } }>(app, "/links/new", {
      path: LEE,
      download: true,
      days: 7,
      note: "for Lee",
    });
    const madeLink = await call<{ done: { id: string; url: string } }>(
      app,
      `/cloud/${link.id}/run`,
      {},
    );
    expect(madeLink.done.url).toContain("#");
    expect(await call<{ id: string }[]>(app, `/links?path=${LEE}`)).toMatchObject([
      { id: madeLink.done.id, state: "live" },
    ]);
    await expect(call(app, "/links/revoke", { path: LEE, id: "abcdefghijklmnop" })).rejects.toThrow(
      `${LEE} has no link abcdefghijklmnop`,
    );
    const revoke = await call<Preview & { link: { note: string } }>(app, "/links/revoke", {
      path: LEE,
      id: madeLink.done.id,
    });
    expect(revoke).toMatchObject({ title: `Revoke a link to ${LEE}`, link: { note: "for Lee" } });
    await call(app, `/cloud/${revoke.id}/run`, {});

    const gone = await call<Preview & { deleted: { links: string[]; hosted: number } }>(
      app,
      "/albums/delete",
      { id: LEE },
    );
    expect(gone.deleted.links).toHaveLength(1);
    expect(gone.deleted.hosted).toBeGreaterThan(0);
    await call(app, `/cloud/${gone.id}/run`, { typed: LEE });
    expect(readLocal(local)).toMatchObject({ albums: {}, loose: [party] });
  });

  test("an album only in the settings, or a Local only folder, is only forgotten", async () => {
    const app = appOf(ctx);
    const d = await folder("Waiting");
    const other = await folder("Other");
    settle({ [LEE]: [{ path: d, skip: [] }], [ANT]: [{ path: d, skip: [] }] }, [other]);
    const waiting = await call<Preview & { deleted: { files: string[]; folders: string[] } }>(
      app,
      "/albums/delete",
      { id: LEE },
    );
    expect(waiting.deleted).toMatchObject({ files: [], hosted: 0, links: [], folders: [d] });
    await call(app, `/cloud/${waiting.id}/run`, { typed: LEE });
    // Another album still has the folder: it doesn't become Local only.
    expect(readLocal(local)).toMatchObject({ albums: { [ANT]: [{ path: d }] }, loose: [other] });

    const loose = await call<Preview>(app, "/albums/delete", { id: other });
    await call(app, `/cloud/${loose.id}/run`, { typed: other });
    expect(readLocal(local).loose).toEqual([]);
    await expect(call(app, "/albums/delete", { id: other })).rejects.toThrow(
      `${other} is no album`,
    );
    await expect(call(app, "/albums/delete", { id: "studio/albums/none" })).rejects.toThrow(
      "studio/albums/none is no album",
    );
  });

  test("with no client bucket (as in CI), no gallery name is taken", async () => {
    vi.stubEnv("CI", "1");
    const app = appOf(ctx);
    const made = await call<Preview & { made: { path: string } }>(app, "/albums/new", {
      kind: "gallery",
      title: "New one",
    });
    expect(made.made.path).toBe("studio/clients/new-one");
  });
});
