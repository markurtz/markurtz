// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The album column's routes through the app: an album's Sync in four lists and its run, making,
// renaming, switching, changing and deleting albums, and a gallery's links. On a scratch copy of
// the site, with a local host and client bucket.
import { saveLog } from "../../../../src/site/history.ts";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  EMPTY,
  keptBeside,
  type Local,
  readLocal,
  saveLocal,
} from "../../../../src/app/albums/local.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs, type News } from "../../../../src/app/jobs.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { addWaiting } from "../../../../src/app/cloud-edit/waiting.ts";
import { keepDraft } from "../../../../src/app/page/drafts.ts";
import { itemFileOf, readFacts } from "../../../../src/catalog/items.ts";
import { itemOf, readRecord, recordPath, writeRecord } from "../../../../src/catalog/records.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { siteDir } from "../../../../src/shared/site.ts";
import { photo, scratch, type Tags } from "../../../helpers/media.ts";
import { siteCopy } from "../../../helpers/site.ts";
import { tick, tickAll, untick } from "../../../helpers/sync.ts";
import { readTicked } from "../../../../src/sync/ticked.ts";

/** The covers an item's page names. */
const coversOf = (path: string): unknown =>
  (readFacts(itemFileOf(itemOf(path)) as string)["top"] as { covers?: unknown } | undefined)
    ?.covers;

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

/** Sets the local settings: each album's folders. */
const settle = (albums: Local["albums"]): void => saveLocal({ ...EMPTY, albums }, local);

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
  const mode = { dev: false };
  // As the app's own: each job starts on the host the Dev switch names now.
  const jobs = new Jobs(() => ({ dev: mode.dev }));
  jobs.listen((n) => news.push(n));
  const gallery = galleryReader(false);
  ctx = {
    key: KEY,
    port: PORT,
    mode,
    localFile: local,
    jobs,
    scanner: { tool, places: new Gazetteer(tool), probe, gallery },
    forgetGalleries: () => {
      forgot += 1;
      gallery.forget();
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
  entry?: string;
  live?: true;
  held?: string[];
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

/** Makes the trip's album, with its folder attached and every picture in it ticked. */
const makeTrip = async (app: ReturnType<typeof appOf>, d: string): Promise<void> => {
  const made = await call<Preview & { made: { path: string } }>(app, "/albums/new", {
    kind: "album",
    title: "Antarctica",
    folders: [{ path: d }],
  });
  await call(app, `/cloud/${made.id}/run`, {});
  tickAll(ANT, d);
};

describe("an album's Sync", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("sends its folder's pictures, as its four lists showed them", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    settle({});
    await makeTrip(app, d);
    expect(readLocal(local)).toMatchObject({ albums: { [ANT]: [{ path: d }] } });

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
    // Forced, every picture goes again: each is repaired.
    const forced = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT, force: true });
    expect(forced.sync.update.map((l) => l.outcome)).toEqual(["repaired", "repaired"]);
    // Sent again by force, the copies take new versions, so caches fetch them; nothing is left
    // to send after.
    const before = readRecord(ANT)?.files.map((f) => f.version) ?? [];
    await call(app, `/cloud/${forced.id}/run`, {});
    const after = readRecord(ANT)?.files.map((f) => f.version) ?? [];
    expect(after.every((v, i) => v !== before[i])).toBe(true);
    const settled = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect([settled.sync.send, settled.sync.update, settled.sync.remove]).toEqual([[], [], []]);
    // Forced again, they go on to versions never used before: no address caches keep comes back.
    const twice = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT, force: true });
    await call(app, `/cloud/${twice.id}/run`, {});
    const third = readRecord(ANT)?.files.map((f) => f.version) ?? [];
    expect(third.every((v, i) => v !== before[i] && v !== after[i])).toBe(true);
    const still = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect([still.sync.send, still.sync.update, still.sync.remove]).toEqual([[], [], []]);
  });

  test("another album's broken record stops only that album; its own stops it, saying why", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    settle({});
    await makeTrip(app, d);
    const torn = "studio/albums/torn";
    mkdirSync(dirname(recordPath(torn)), { recursive: true });
    writeFileSync(recordPath(torn), "files: [\n");
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync.send.map((l) => l.name)).toEqual(["a.jpg", "b.jpg"]);
    await call(app, `/cloud/${shown.id}/run`, {});
    expect(readRecord(ANT)?.files).toHaveLength(2);
    // The broken one is still an album to delete, and its own sync says what is wrong with it.
    await expect(call(app, "/album-sync/preview", { album: torn })).rejects.toThrow(/media\.yaml/);
    const gone = await call<Preview>(app, "/albums/delete", { id: ANT });
    await call(app, `/cloud/${gone.id}/run`, { typed: ANT });
    expect(readRecord(ANT)).toBeUndefined();
  });

  test("lays the edits kept for Publish over the files, asked or not: typed words never go back", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await makeTrip(app, d);
    await call(
      app,
      `/cloud/${(await call<SyncPreview>(app, "/album-sync/preview", { album: ANT })).id}/run`,
      {},
    );
    // Words typed for a.jpg, not yet written into it, go to the site with its copies.
    const held = [
      { title: "Words of a.jpg", edit: { files: [join(d, "a.jpg")], set: { alt: "A seal" } } },
    ];
    const copies = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      held: held.map((h) => h.edit),
    });
    await call(app, `/cloud/${copies.id}/run`, {});
    expect(readRecord(ANT)?.files[0]?.alt).toBe("A seal");
    // Another window, or a sync that names no edits, reads the ones this machine keeps.
    const put = (over: string) =>
      app.request("/api/held", {
        method: "PUT",
        headers: {
          host: `127.0.0.1:${PORT}`,
          cookie: `${KEY_COOKIE}=${KEY}`,
          "content-type": "application/json",
        },
        // An edit of a picture only the site has is written to the site, never laid on a file.
        body: JSON.stringify({
          album: ANT,
          held: [
            ...held,
            {
              title: "Words of 7",
              edit: { files: [], cloud: [{ album: ANT, entry: "7" }], set: { alt: "Ice" } },
            },
          ],
          carried: [],
          over,
        }),
      });
    const res = await put("");
    expect(res.ok).toBe(true);
    // A second write made over nothing held, as a window that never read the first would: refused.
    const late = await put("");
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({
      held: expect.arrayContaining(held),
      version: ((await res.json()) as { version: string }).version,
    });
    const plain = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect([plain.sync.send, plain.sync.update]).toEqual([[], []]);
  });

  test("names the site's words a file's own would replace, and keeps the rest of the line", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await makeTrip(app, d);
    await call(
      app,
      `/cloud/${(await call<SyncPreview>(app, "/album-sync/preview", { album: ANT })).id}/run`,
      {},
    );
    // Words typed on the site some other way than a held edit: the file still says otherwise.
    const record = readRecord(ANT) as NonNullable<ReturnType<typeof readRecord>>;
    writeRecord(ANT, {
      ...record,
      files: record.files.map((f) =>
        f.name === "a.jpg" ? Object.assign({}, f, { alt: "Typed on the site", caption: "Ice" }) : f,
      ),
    });
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync.update).toEqual([
      expect.objectContaining({
        name: "a.jpg",
        // Alt text is in the copies, so they go again; a caption the file lacks stays.
        outcome: "repaired",
        replaces: [{ field: "alt", site: "Typed on the site", file: "A penguin" }],
      }),
    ]);
  });

  test("one Sync of an album at a time: a second waits, kept, until the first ends", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await makeTrip(app, d);
    const one = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    const two = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    const first = call(app, `/cloud/${one.id}/run`, {});
    await expect(call(app, `/cloud/${two.id}/run`, {})).rejects.toThrow(
      "Sync antarctica waits: another one is running for this album",
    );
    await first;
    // Kept, it is checked again once the first has ended: what it showed has changed since.
    await expect(call(app, `/cloud/${two.id}/run`, {})).rejects.toThrow(
      "changed since the preview",
    );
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

    // Both unticked now: both are leaving, each by its file number.
    untick(ANT, [join(d, "a.jpg"), join(d, "b.jpg")]);
    const leaving = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(leaving.sync.remove.map((l) => [l.name, l.outcome, l.entry])).toEqual([
      ["a.jpg", "leaving", "1"],
      ["b.jpg", "leaving", "2"],
    ]);
    const one = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      stay: ["2"],
    });
    expect(one.sync.remove.map((l) => l.name)).toEqual(["a.jpg"]);
    const ran = await call<{ done: { removed: { removed: number[] } } }>(
      app,
      `/cloud/${one.id}/run`,
      {},
    );
    expect(ran.done.removed.removed).toEqual([1]);
    expect(readRecord(ANT)?.files.map((f) => f.name)).toEqual(["b.jpg"]);

    // A picture only the site has leaves the same way once unticked, and only then: ticked, it
    // stays though its file is gone.
    rmSync(join(d, "b.jpg"));
    const gone = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(gone.sync.remove.map((l) => [l.name, l.entry])).toEqual([["b.jpg", "2"]]);
    tick(ANT, [join(d, "b.jpg")]);
    const kept = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(kept.sync.remove).toEqual([]);
    untick(ANT, [join(d, "b.jpg")]);
    const off = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    await call(app, `/cloud/${off.id}/run`, {});
    expect(readRecord(ANT)?.files).toEqual([]);
  });

  test("lists a picture held back before that now goes live; unticked, it stays held", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await makeTrip(app, d);
    const first = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    await call(app, `/cloud/${first.id}/run`, {});
    // Kept a draft by an older run, though it has alt text now.
    const record = readRecord(ANT) as NonNullable<ReturnType<typeof readRecord>>;
    const { draft: _draft, ...live } = record;
    writeRecord(ANT, {
      ...live,
      files: record.files.map((f) => Object.assign({}, f, { draft: true })),
    });
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync.update.map((l) => [l.name, l.outcome, l.live])).toEqual([
      ["a.jpg", "details changed", true],
      ["b.jpg", "details changed", true],
    ]);
    const one = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      leave: [join(d, "b.jpg")],
    });
    await call(app, `/cloud/${one.id}/run`, {});
    expect(readRecord(ANT)?.files.map((f) => [f.name, f.draft])).toEqual([
      ["a.jpg", undefined],
      ["b.jpg", true],
    ]);
  });

  test("lists what can't go apart, unticked, and sends the rest", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await photo(
      d,
      "c.jpg",
      good("2024:12:28 11:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      {
        color: "#333333",
      },
    );
    await makeTrip(app, d);
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync.send.map((l) => [l.name, l.held])).toEqual([
      ["a.jpg", undefined],
      ["b.jpg", undefined],
      ["c.jpg", ["no alt text"]],
    ]);
    expect(shown.sync.parts[0]).not.toHaveProperty("blocked");
    const done = await call<{ done: { sent: { sent: number }[] } }>(
      app,
      `/cloud/${shown.id}/run`,
      {},
    );
    expect(done.done.sent[0]).toMatchObject({ sent: 2 });
    expect(readRecord(ANT)?.files.map((f) => f.name)).toEqual(["a.jpg", "b.jpg"]);
  });

  test("holds back a picture with cloud edits waiting, unless asked to send it anyway", async () => {
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    await makeTrip(app, d);
    const all = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    await call(app, `/cloud/${all.id}/run`, {});
    addWaiting(local, ANT, [
      {
        id: "cloud-1-1",
        title: "alt for a.jpg",
        set: { alt: "A seal" },
        add: [],
        remove: [],
        targets: [
          { ref: { files: [], cloud: { album: ANT, entry: "1" } }, was: { alt: "A penguin" } },
        ],
        source: "edit",
        reason: "made in the cloud",
      },
      {
        id: "cloud-1-x",
        title: "alt for gone.jpg",
        set: { alt: "x" },
        add: [],
        remove: [],
        targets: [{ ref: { files: [], cloud: { album: ANT, entry: "9" } }, was: {} }],
        source: "edit",
      },
    ]);
    const held = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT, force: true });
    expect(held.sync.writeBack).toEqual([
      {
        name: "a.jpg",
        file: join(d, "a.jpg"),
        outcome: "edited in the cloud",
        entry: "1",
        edits: ["alt for a.jpg"],
      },
    ]);
    expect(held.sync.update.map((l) => l.name)).toEqual(["b.jpg"]);
    const anyway = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      force: true,
      sendWaiting: ["1"],
    });
    expect(anyway.sync.update.map((l) => l.name)).toEqual(["a.jpg", "b.jpg"]);
  });

  test("removes a leaving picture by its file number, never another of the same name", async () => {
    const app = appOf(ctx);
    const d = join(lib, "Antarctica");
    mkdirSync(d);
    const five = { "XMP-xmp:Rating": 5 };
    await photo(d, "a.jpg", good("2024:12:28 09:00:00", five), { color: "#111111" });
    await photo(d, "b.jpg", good("2024:12:28 10:00:00", five), { color: "#222222" });
    const more = join(lib, "More");
    mkdirSync(more);
    await photo(more, "a.jpg", good("2024:12:29 09:00:00"), { color: "#777777" });
    await photo(more, "b.jpg", good("2024:12:29 10:00:00"), { color: "#888888" });
    await makeTrip(app, d);
    settle({
      [ANT]: [{ path: d }, { path: more }],
    });
    tickAll(ANT, more);
    const all = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      allowGaps: true,
    });
    await call(app, `/cloud/${all.id}/run`, {});
    const before = readRecord(ANT)?.files ?? [];
    expect(before.map((f) => f.name).toSorted()).toEqual(["a.jpg", "a.jpg", "b.jpg", "b.jpg"]);
    // The second folder's pictures are unticked; the first's, with the same names, stay.
    untick(ANT, [join(more, "a.jpg"), join(more, "b.jpg")]);
    const leaving = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(leaving.sync.remove).toHaveLength(2);
    // With Dev on, a Sync that only takes pictures off is refused too: they have no dev host.
    ctx.mode.dev = true;
    try {
      await expect(call(app, "/album-sync/preview", { album: ANT })).rejects.toThrow(
        `Dev is on, and syncing ${ANT} has no dev host`,
      );
    } finally {
      ctx.mode.dev = false;
    }
    // Keeping one of them on the site keeps that one only.
    const stays = leaving.sync.remove[1] as Line;
    const one = await call<SyncPreview>(app, "/album-sync/preview", {
      album: ANT,
      stay: [stays.entry as string],
    });
    const goes = one.sync.remove[0] as Line;
    expect(one.sync.remove).toEqual([leaving.sync.remove[0]]);
    await call(app, `/cloud/${one.id}/run`, {});
    expect(readRecord(ANT)?.files.map((f) => String(f.n))).toEqual(
      before.map((f) => String(f.n)).filter((n) => n !== goes.entry),
    );
  });

  test("sends to an item the site has a file for, with nothing sent yet, from an empty record", async () => {
    const app = appOf(ctx);
    const ice = "studio/albums/iceland-2025";
    const d = await folder("Iceland");
    settle({ [ice]: [{ path: d }] });
    tickAll(ice, d);
    expect(readRecord(ice)).toBeUndefined();
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ice });
    expect(shown.sync.send.map((l) => [l.name, l.outcome])).toEqual([
      ["a.jpg", "new"],
      ["b.jpg", "new"],
    ]);
    expect(shown.sync.parts[0]).toMatchObject({ starts: "live" });
    await call(app, `/cloud/${shown.id}/run`, {});
    expect(readRecord(ice)?.files.map((f) => f.name)).toEqual(["a.jpg", "b.jpg"]);
    expect(readRecord(ice)).not.toHaveProperty("draft");
    // Sent once, it starts no more.
    const again = await call<SyncPreview>(app, "/album-sync/preview", { album: ice });
    expect(again.sync.parts[0]).not.toHaveProperty("starts");
  });

  test("an item whose own file says it is a draft starts as one", async () => {
    const app = appOf(ctx);
    const ice = "studio/albums/iceland-2025";
    const file = join(siteDir(), "src/content/studio/albums/iceland-2025/page.yaml");
    writeFileSync(file, `draft: true\n${readFileSync(file, "utf8")}`);
    const d = await folder("Iceland");
    settle({ [ice]: [{ path: d }] });
    tickAll(ice, d);
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ice });
    expect(shown.sync.parts[0]).toMatchObject({ starts: "draft" });
    await call(app, `/cloud/${shown.id}/run`, {});
    expect(readRecord(ice)?.draft).toBe(true);
  });

  test("sends only what goes to the album: a nested folder that goes elsewhere stays out", async () => {
    // One attached to nothing goes with the folder it is in.
    const app = appOf(ctx);
    const d = await folder("Antarctica");
    const party = await folder("Party", d);
    const quiet = await folder("Quiet", d);
    settle({ [ANT]: [{ path: d }], [LEE]: [{ path: party }] });
    await makeTrip(app, d).catch(() => undefined);
    tickAll(ANT, d);
    tickAll(LEE, party);
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync.send.map((l) => l.file).toSorted()).toEqual(
      [join(d, "a.jpg"), join(d, "b.jpg"), join(quiet, "a.jpg"), join(quiet, "b.jpg")].toSorted(),
    );

    const gallery = await call<SyncPreview>(app, "/album-sync/preview", { album: LEE });
    expect(gallery.sync.send.map((l) => l.file)).toEqual([
      join(party, "a.jpg"),
      join(party, "b.jpg"),
    ]);
    expect(gallery.sync.parts[0]).toMatchObject({ kind: "gallery", path: LEE });
    await call(app, `/cloud/${gallery.id}/run`, {});
  });

  test("leaving a gallery photo out of a Sync drops Download all, and says so first", async () => {
    const app = appOf(ctx);
    const party = await folder("Lee party");
    settle({ [LEE]: [{ path: party }] });
    tickAll(LEE, party);
    const zip = join(process.env["MEDIA_CLIENT_DIR"] as string, "galleries/lee-party/all.zip");
    const first = await call<SyncPreview>(app, "/album-sync/preview", { album: LEE });
    expect(first.sync.parts[0]).toMatchObject({ zip: true, noZip: false });
    await call(app, `/cloud/${first.id}/run`, {});
    expect(existsSync(zip)).toBe(true);

    await photo(party, "c.jpg", good("2024:12:28 11:00:00", { "XMP-xmp:Rating": 5 }), {
      color: "#333333",
    });
    tick(LEE, [join(party, "c.jpg")]);
    const part = await call<SyncPreview>(app, "/album-sync/preview", {
      album: LEE,
      leave: [join(party, "a.jpg")],
    });
    expect(part.sync.send.map((l) => l.name)).toEqual(["c.jpg"]);
    expect(part.sync.parts[0]).toMatchObject({ zip: false, noZip: true });
    await call(app, `/cloud/${part.id}/run`, {});
    expect(existsSync(zip)).toBe(false);

    // Unticked now, a and b go by their photo ids.
    untick(LEE, [join(party, "a.jpg"), join(party, "b.jpg")]);
    const leaving = await call<SyncPreview>(app, "/album-sync/preview", { album: LEE });
    expect(leaving.sync.remove.map((l) => [l.name, l.entry])).toEqual([
      ["a.jpg", "a"],
      ["b.jpg", "b"],
    ]);
    const ran = await call<{ done: { removed: { removed: string[] } } }>(
      app,
      `/cloud/${leaving.id}/run`,
      {},
    );
    expect(ran.done.removed.removed).toEqual(["a", "b"]);
  });

  test("a gallery's page goes up only once checked, and one naming a leaving photo stops it", async () => {
    const app = appOf(ctx);
    const party = await folder("Lee party");
    settle({ [LEE]: [{ path: party }] });
    tickAll(LEE, party);
    const json = join(
      process.env["MEDIA_CLIENT_DIR"] as string,
      "galleries/lee-party/gallery.json",
    );
    const first = await call<SyncPreview>(app, "/album-sync/preview", { album: LEE });
    await call(app, `/cloud/${first.id}/run`, {});

    // Edits from the old media window stop a Send until the page is converted, so none is lost.
    keepDraft(local, LEE, {
      base: "old",
      edits: [{ op: "intro", title: "Intro", text: "Not sent." }],
    });
    await photo(party, "c.jpg", good("2024:12:28 11:00:00", { "XMP-xmp:Rating": 5 }), {
      color: "#333333",
    });
    tick(LEE, [join(party, "c.jpg")]);
    await expect(call(app, "/album-sync/preview", { album: LEE })).rejects.toThrow(
      "convert its page in the panel first",
    );
    expect(readFileSync(json, "utf8")).not.toContain("Not sent.");
    keepDraft(local, LEE, null);
    // Its page in gallery.yaml's short form goes up with the photos; no deploy waits on it.
    writeFileSync(join(party, "gallery.yaml"), "body:\n  - text: Checked.\n");
    const checked = await call<SyncPreview>(app, "/album-sync/preview", { album: LEE });
    await call(app, `/cloud/${checked.id}/run`, {});
    expect(readFileSync(json, "utf8")).toContain("Checked.");

    // A page that shows a photo the Sync takes away stops it, so nothing leaves.
    writeFileSync(
      join(party, "gallery.yaml"),
      "flow: written\nbody:\n  - media: [a]\n    id: run\n",
    );
    untick(LEE, [join(party, "a.jpg"), join(party, "b.jpg")]);
    const leaving = await call<SyncPreview & { sync: { page?: { leaving?: string[] } } }>(
      app,
      "/album-sync/preview",
      { album: LEE },
    );
    expect(leaving.sync.page?.leaving).toEqual([
      'block "run" shows file a, which this Sync takes away',
    ]);
    await expect(call(app, `/cloud/${leaving.id}/run`, {})).rejects.toThrow(
      'block "run" shows file a',
    );
    expect(readFileSync(json, "utf8")).toContain('"a"');
  });

  test("says which folders are offline, and refuses what has no Sync", async () => {
    const app = appOf(ctx);
    const gone = join(lib, "Unplugged");
    settle({ [ANT]: [{ path: gone }] });
    const shown = await call<SyncPreview>(app, "/album-sync/preview", { album: ANT });
    expect(shown.sync).toMatchObject({ offline: [gone], send: [], parts: [] });
    expect(shown.sync.remove).toEqual([]);
    await expect(call(app, "/album-sync/preview", { album: lib })).rejects.toThrow(
      `${lib} has no folder attached`,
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
    const d = await folder("Ice");
    settle({});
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
    // A folder that has gone stops it at the look, before any record is made.
    const other = await folder("Other");
    await expect(
      call(app, "/albums/new", {
        kind: "album",
        title: "Gone",
        folders: [{ path: other }, { path: join(lib, "gone") }],
      }),
    ).rejects.toThrow(`${join(lib, "gone")}: no such folder`);
    expect(readRecord("studio/albums/gone")).toBeUndefined();
    await expect(call(app, "/albums/new", { kind: "gallery", title: "Empty" })).rejects.toThrow(
      "a client gallery is made from a folder",
    );

    expect(readLocal(local).albums).toEqual({ "studio/albums/ice-cave": [{ path: d }] });
    tickAll("studio/albums/ice-cave", d);
    const sync = await call<Preview>(app, "/album-sync/preview", {
      album: "studio/albums/ice-cave",
    });
    await call(app, `/cloud/${sync.id}/run`, {});
    const details = await call<Preview & { changed: { notes: string[] } }>(app, "/albums/details", {
      id: "studio/albums/ice-cave",
      set: { cover: 2, title: "", order: "name" },
    });
    expect(details.changed.notes).toEqual(["cover 02", "order by name"]);
    await call(app, `/cloud/${details.id}/run`, {});
    expect(coversOf("studio/albums/ice-cave")).toEqual([2]);

    const gone = await call<Preview & { deleted: { files: string[]; folders: string[] } }>(
      app,
      "/albums/delete",
      { id: "studio/albums/ice-cave" },
    );
    expect(gone.deleted.files.length).toBeGreaterThan(0);
    expect(gone.deleted.folders).toEqual([d]);
    await expect(call(app, `/cloud/${gone.id}/run`, { typed: "ice-cave" })).rejects.toThrow(
      "type studio/albums/ice-cave to delete it",
    );
    await call(app, `/cloud/${gone.id}/run`, { typed: "studio/albums/ice-cave" });
    expect(readRecord("studio/albums/ice-cave")).toBeUndefined();
    // Its ticked list goes with it: an album made again at its address starts with none.
    expect(readTicked("studio/albums/ice-cave")).toMatchObject({ from: "new", ticked: [] });
    // Its folder is attached to nothing now; its files stay.
    expect(readLocal(local)).toEqual({ ...EMPTY, albums: {} });
  });

  test("a new client gallery's title goes in its folder's gallery.yaml, unless it names one", async () => {
    const app = appOf(ctx);
    settle({});
    const other = await folder("Lee brunch");
    writeFileSync(join(other, "gallery.yaml"), "title: Brunch # theirs\n");
    const kept = await call<Preview & { made: { titled?: string } }>(app, "/albums/new", {
      kind: "gallery",
      title: "Lee brunch",
      folders: [{ path: other }],
    });
    expect(kept.made.titled).toBeUndefined();
    const placed = await folder("Lee picnic");
    writeFileSync(join(placed, "gallery.yaml"), "place: Park\n");
    const picnic = await call<Preview>(app, "/albums/new", {
      kind: "gallery",
      title: "Lee picnic",
      folders: [{ path: placed }],
    });
    await call(app, `/cloud/${picnic.id}/run`, {});
    expect(readFileSync(join(placed, "gallery.yaml"), "utf8")).toBe(
      "title: Lee picnic\nplace: Park\n",
    );
    writeFileSync(join(placed, "gallery.yaml"), "");
    await call(
      app,
      `/cloud/${(await call<Preview>(app, "/albums/new", { kind: "gallery", title: "Lee nap", folders: [{ path: placed }] })).id}/run`,
      {},
    );
    expect(readFileSync(join(placed, "gallery.yaml"), "utf8")).toBe("title: Lee nap\n");
  });

  test("a gallery made by another window between the preview and the run is not written over", async () => {
    const app = appOf(ctx);
    const party = await folder("Lee party");
    settle({});
    const made = await call<Preview>(app, "/albums/new", {
      kind: "gallery",
      title: "Lee party",
      folders: [{ path: party }],
    });
    const there = join(process.env["MEDIA_CLIENT_DIR"] as string, "galleries/lee-party");
    mkdirSync(there, { recursive: true });
    writeFileSync(join(there, "gallery.json"), "{}");
    await expect(call(app, `/cloud/${made.id}/run`, {})).rejects.toThrow(
      `${LEE} is taken: give it another name`,
    );
    expect(readLocal(local).albums[LEE]).toBeUndefined();
  });

  test("a client gallery is made in the settings, gets links, and is deleted with them", async () => {
    const app = appOf(ctx);
    const party = await folder("Lee party");
    settle({});
    const made = await call<Preview & { made: { path: string; draft: boolean } }>(
      app,
      "/albums/new",
      { kind: "gallery", title: "Lee party", folders: [{ path: party }] },
    );
    expect(made.made).toMatchObject({
      path: LEE,
      draft: false,
      titled: join(party, "gallery.yaml"),
      // Its two photos, said before it is made.
      found: 2,
    });
    expect(made.title).toBe("New client gallery: Lee party");
    expect(existsSync(join(party, "gallery.yaml"))).toBe(false);
    await call(app, `/cloud/${made.id}/run`, {});
    // Its title goes in its folder's gallery.yaml, made for it; one already titled keeps its own.
    expect(readFileSync(join(party, "gallery.yaml"), "utf8")).toBe("title: Lee party\n");
    expect(readLocal(local)).toMatchObject({
      albums: { [LEE]: [{ path: party }] },
    });
    await expect(
      call(app, "/albums/new", { kind: "gallery", title: "x", name: "lee-party" }),
    ).rejects.toThrow(`${LEE} is taken`);
    await expect(call(app, "/albums/details", { id: LEE, set: { title: "x" } })).rejects.toThrow(
      "gallery.yaml",
    );

    tickAll(LEE, party);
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
    // Activity says it, by whom it is for.
    expect(saveLog(keptBeside(local).saves).all()[0]).toMatchObject({
      kind: "linked",
      what: "for Lee",
      folder: LEE,
    });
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
    expect(readLocal(local)).toEqual({ ...EMPTY, albums: {} });
  });

  test("an album only in the settings is only forgotten; a folder is no album", async () => {
    const app = appOf(ctx);
    const d = await folder("Waiting");
    const other = await folder("Other");
    settle({ [LEE]: [{ path: d }], [ANT]: [{ path: d }] });
    const waiting = await call<Preview & { deleted: { files: string[]; folders: string[] } }>(
      app,
      "/albums/delete",
      { id: LEE },
    );
    expect(waiting.deleted).toMatchObject({ files: [], hosted: 0, links: [], folders: [d] });
    await call(app, `/cloud/${waiting.id}/run`, { typed: LEE });
    // Another album still has the folder.
    expect(readLocal(local)).toEqual({ ...EMPTY, albums: { [ANT]: [{ path: d }] } });
    await expect(call(app, "/albums/delete", { id: other })).rejects.toThrow(
      `${other} is no album`,
    );
    await expect(call(app, "/albums/delete", { id: "studio/albums/none" })).rejects.toThrow(
      "studio/albums/none is no album",
    );
  });

  test("a client bucket that can't be listed stops a new gallery and a gallery's delete", async () => {
    const app = appOf(ctx);
    settle({ [LEE]: [{ path: await folder("Lee party") }] });
    vi.stubEnv("CI", "1");
    await expect(call(app, "/albums/new", { kind: "gallery", title: "New one" })).rejects.toThrow(
      "the client galleries can't be listed: Client galleries are made on your own machine",
    );
    await expect(call(app, "/albums/delete", { id: LEE })).rejects.toThrow(
      "the client galleries can't be listed",
    );
    // An item never asks the bucket.
    const made = await call<Preview & { made: { path: string } }>(app, "/albums/new", {
      kind: "album",
      title: "No bucket",
      folders: [{ path: await folder("No bucket") }],
    });
    expect(made.made.path).toBe("studio/albums/no-bucket");
  });
});
