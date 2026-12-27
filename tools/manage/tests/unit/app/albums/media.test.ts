// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's media: the cloud's entries merged with its folders' files, each saying where it is
// and how the next Sync changes it. On a scratch copy of the site, with a local host.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Gallery } from "@markurtz/media-contract/gallery";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { checkLocal } from "../../../../src/app/albums/local.ts";
import { albumMedia, photoFacts, recordFacts } from "../../../../src/app/albums/media.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import type { Scanner } from "../../../../src/app/scan.ts";
import { allRecords, readRecord } from "../../../../src/catalog/records.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { pdf, photo, raw, scratch, type Tags } from "../../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";
import { readTicked } from "../../../../src/sync/ticked.ts";
import { syncNow, tick, tickAll, tickedDir } from "../../../helpers/sync.ts";

const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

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

let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_DRIVER", "");
  vi.stubEnv("MANAGE_CLIENT_DIR", scratch());
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** The app's reader, with these client galleries. */
const scanner = (galleries: Record<string, Gallery> = {}): Scanner => ({
  tool,
  places: new Gazetteer(tool),
  probe,
  gallery: (id) => Promise.resolve(galleries[id]),
});

/** Where an album's cloud side comes from, now. */
const side = (s: Scanner) => ({ records: allRecords(), gallery: s.gallery });

/** Each picture's name, where it is, and its mark. */
const shown = (pictures: readonly { id: string; where: string; mark?: string }[]) =>
  pictures.map((p) => [p.id.slice(p.id.lastIndexOf("/") + 1), p.where, p.mark]);

describe("an album's media", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("says once that the ticked list was started again, whichever read met the broken one", async () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    mkdirSync(tickedDir(), { recursive: true });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    writeFileSync(join(tickedDir(), `${encodeURIComponent(ANT)}.json`), "{ not json");
    // The page's own read of its list comes first.
    readTicked(ANT);
    const s = scanner();
    const read = async () => (await albumMedia(s, checkLocal({}), ANT, side(s))).ticked;
    expect(await read()).toMatchObject({ restarted: true });
    expect(await read()).not.toHaveProperty("restarted");
  });

  test("merges the record's files with its folders', by fingerprint", async () => {
    const d = scratch();
    putRecord(site, ANT, { kind: "album" });
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
    await photo(d, "b.jpg", good("2024:12:28 10:00:00"), { color: "#222222" });
    await photo(d, "z.jpg", good("2024:12:28 12:00:00"), { color: "#333333" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });
    // a re-edited, b gone from the folder (only the cloud has it), c new, z renamed.
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#999999" });
    rmSync(join(d, "b.jpg"));
    rmSync(join(d, "z.jpg"));
    await photo(d, "renamed.jpg", good("2024:12:28 12:00:00"), { color: "#333333" });
    await photo(d, "c.jpg", good("2024:12:28 11:00:00"), { color: "#444444" });
    const local = checkLocal({ albums: { [ANT]: [{ path: d }, { path: "/drive/gone" }] } });
    const s = scanner();
    const media = await albumMedia(s, local, ANT, side(s));
    expect(shown(media.pictures)).toEqual([
      ["a.jpg", "both", "changed"],
      [`${ANT.slice(ANT.lastIndexOf("/") + 1)}#2`, "cloud", undefined],
      // New since, so not ticked: it waits to be ticked.
      ["c.jpg", "local", undefined],
      // Matched by its pixels; the new name is a change for Sync to send.
      ["renamed.jpg", "both", "changed"],
    ]);
    const cloudOnly = media.pictures[1];
    expect(cloudOnly?.cloud).toMatchObject({ ref: { album: ANT, entry: "2" }, name: "b.jpg" });
    expect(cloudOnly?.facts).toMatchObject({
      taken: "2024-12-28 10:00:00",
      zone: "-03:00",
      town: "Ushuaia",
      country: "Argentina",
      countryCode: "AR",
      alt: "A penguin",
    });
    expect(cloudOnly?.day).toBe("2024-12-28");
    expect(cloudOnly).not.toHaveProperty("stack");
    expect(media.pictures[0]?.stack?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(media.absent).toEqual([{ to: ANT, name: "b.jpg" }]);
    expect(media.offline).toEqual(["/drive/gone"]);
    expect(media.pictures[2]?.standing).toMatchObject({ state: "off", off: "unticked" });
    expect(media.attention).toBe(2);

    // An album no folder feeds: all of it from the cloud, drafts marked.
    const record = readRecord(ANT) as NonNullable<ReturnType<typeof readRecord>>;
    putRecord(site, ANT, { ...record, draft: true });
    const cloud = await albumMedia(s, checkLocal({}), ANT, side(s));
    expect(cloud.pictures.map((p) => [p.where, p.cloud?.draft])).toEqual([
      ["cloud", true],
      ["cloud", true],
      ["cloud", true],
    ]);

    // A film plays from its 1080p copy on the media host, where there is one.
    const first = record.files[0] as NonNullable<(typeof record.files)[number]>;
    putRecord(site, ANT, {
      ...record,
      files: [{ ...first, kind: "video", copies: [1080], duration: "0:12" }],
    });
    const host = { ...side(s), url: (key: string) => `https://media.test/${key}` };
    const [film] = (await albumMedia(s, checkLocal({}), ANT, host)).pictures;
    expect(film?.cloud?.film).toBe(
      `https://media.test/${ANT}/${String(first.n).padStart(2, "0")}/video-1080p-${first.version}.mp4`,
    );
    const [plain] = (await albumMedia(s, checkLocal({}), ANT, side(s))).pictures;
    expect(plain?.cloud).not.toHaveProperty("film");
    expect(plain?.cloud).not.toHaveProperty("hdr");

    // A photo sent with HDR says so.
    putRecord(site, ANT, { ...record, files: [{ ...first, hdr: true }] });
    const [hdr] = (await albumMedia(s, checkLocal({}), ANT, side(s))).pictures;
    expect(hdr?.cloud?.hdr).toBe(true);
  });

  test("merges a client gallery's photos, a film among them", async () => {
    const d = scratch();
    await photo(d, "p1.jpg", good("2026:06:14 18:00:00"), { color: "#111111" });
    const s0 = scanner();
    const first = await albumMedia(
      s0,
      checkLocal({ albums: { [LEE]: [{ path: d }] } }),
      LEE,
      side(s0),
    );
    const fp = first.pictures[0]?.stack?.fingerprint as string;
    const gallery = {
      id: "lee-party",
      photos: [
        { id: "p1", fp, file: "P1.JPG", taken: "2026-06-14T18:00:00", w: 4, h: 3 },
        {
          id: "v1",
          file: "dance.mp4",
          taken: "2026-06-14T19:00:00",
          w: 1920,
          h: 1080,
          film: { copies: [1080], duration: "0:10" },
          who: ["Lee family|Lee"],
          where: "Austin",
        },
        { id: "p2", file: "p2.jpg", taken: "", w: 4, h: 3, hdr: true },
        { id: "p3", file: "p3.jpg", taken: "", w: 4, h: 3 },
        { id: "v0", file: "v0.jpg", taken: "2026-06-14T19:00:00", w: 4, h: 3 },
      ],
    } as unknown as Gallery;
    const s = scanner({ "lee-party": gallery });
    const media = await albumMedia(
      s,
      checkLocal({ albums: { [LEE]: [{ path: d }] } }),
      LEE,
      side(s),
    );
    expect(media.pictures.map((p) => [p.id.slice(p.id.lastIndexOf("/") + 1), p.where])).toEqual([
      ["p1.jpg", "both"],
      ["lee-party#v0", "cloud"],
      ["lee-party#v1", "cloud"],
      ["lee-party#p2", "cloud"],
      ["lee-party#p3", "cloud"],
    ]);
    expect(media.pictures[2]?.cloud).toEqual({
      ref: { album: LEE, entry: "v1" },
      name: "dance.mp4",
      kind: "video",
      width: 1920,
      height: 1080,
    });
    expect(media.pictures[2]?.facts).toMatchObject({ who: ["Lee family|Lee"], town: "Austin" });
    expect(media.pictures[3]).not.toHaveProperty("day");
    // A photo sent with HDR says so; the rest don't.
    expect(media.pictures.map((p) => p.cloud?.hdr)).toEqual([
      undefined,
      undefined,
      undefined,
      true,
      undefined,
    ]);
  });

  test("folders read as one: a stack once, and only what none of them has is missing", async () => {
    const base = scratch();
    const [day1, day2, originals, exports] = ["Day 1", "Day 2", "originals", "exports"].map((n) =>
      join(base, n),
    ) as [string, string, string, string];
    for (const dir of [day1, day2, originals, exports]) mkdirSync(dir);
    putRecord(site, ANT, { kind: "album" });
    await photo(day1, "a.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
    await photo(day2, "b.jpg", good("2024:12:29 09:00:00"), { color: "#222222" });
    await photo(day2, "gone.jpg", good("2024:12:29 10:00:00"), { color: "#333333" });
    tickAll(ANT, base);
    await syncNow([day1, day2], { to: ANT });
    rmSync(join(day2, "gone.jpg"));
    // A RAW in one attached folder, its export in another.
    raw(originals, "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:30 09:00:00" });
    await photo(exports, "IMG_1.jpg", good("2024:12:30 09:00:00"), { color: "#444444" });
    const local = checkLocal({
      albums: { [ANT]: [{ path: day1 }, { path: day2 }, { path: originals }, { path: exports }] },
    });
    const s = scanner();
    const media = await albumMedia(s, local, ANT, side(s));
    expect(shown(media.pictures)).toEqual([
      ["a.jpg", "both", undefined],
      ["b.jpg", "both", undefined],
      [`${ANT.slice(ANT.lastIndexOf("/") + 1)}#3`, "cloud", undefined],
      ["IMG_1.jpg", "local", undefined],
    ]);
    expect(media.pictures[3]?.stack?.files.map((f) => f.name)).toEqual(["IMG_1.jpg", "IMG_1.CR3"]);
    expect(media.absent).toEqual([{ to: ANT, name: "gone.jpg" }]);
  });

  test("two pictures of one name in two folders are two pictures: only the page's own is ticked", async () => {
    const base = scratch();
    const [one, two] = ["shoot-1", "shoot-2"].map((n) => join(base, n)) as [string, string];
    for (const dir of [one, two]) mkdirSync(dir);
    putRecord(site, ANT, { kind: "album" });
    // Two cameras, or a counter that rolled over: the same name, other pixels.
    await photo(one, "IMG_0001.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
    await photo(two, "IMG_0001.jpg", good("2024:12:29 09:00:00"), { color: "#999999" });
    tick(ANT, [join(one, "IMG_0001.jpg")]);
    await syncNow([one], { to: ANT });
    // The list as an album that was on the site before starts with: no file, only the page's.
    rmSync(tickedDir(), { recursive: true });
    const local = checkLocal({ albums: { [ANT]: [{ path: one }, { path: two }] } });
    const s = scanner();
    const read = async () => {
      const media = await albumMedia(s, local, ANT, side(s));
      return media.pictures.map((p) => [p.id.slice(base.length + 1), p.where, p.standing.ticked]);
    };
    const apart = [
      ["shoot-1/IMG_0001.jpg", "both", true],
      ["shoot-2/IMG_0001.jpg", "local", false],
    ];
    expect(await read()).toEqual(apart);
    // Sent, the page's own is in its record here; the other is not.
    const staged = (await albumMedia(s, local, ANT, side(s))).pictures.map(
      (p) => p.standing.staged,
    );
    expect(staged).toEqual([true, undefined]);
    // And nothing of the other folder's goes up, or stands in for the page's own.
    await syncNow([one, two], { to: ANT });
    expect(readRecord(ANT)?.files).toHaveLength(1);
    expect(await read()).toEqual(apart);
    // With the page's own gone from the folders, the file of its name is that picture, edited.
    rmSync(join(one, "IMG_0001.jpg"));
    expect(await read()).toEqual([["shoot-2/IMG_0001.jpg", "both", true]]);
  });

  test("says each picture's standing: only a ticked one goes, and a kind it doesn't take is out", async () => {
    const d = scratch();
    putRecord(site, ANT, { kind: "album" });
    mkdirSync(join(d, "Rejects"));
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
    await photo(d, "b.jpg", good("2024:12:28 10:00:00"), { color: "#222222" });
    // A subfolder's files are listed like any other: every file of a folder is.
    await photo(join(d, "Rejects"), "c.jpg", good("2024:12:28 11:00:00"), { color: "#333333" });
    pdf(d, "notes.pdf");
    tick(ANT, [join(d, "a.jpg")]);
    const local = checkLocal({ albums: { [ANT]: [{ path: d }] } });
    const s = scanner();
    const media = await albumMedia(s, local, ANT, side(s));
    const by = (name: string) => media.pictures.find((p) => p.id.endsWith(`/${name}`));
    expect(by("a.jpg")?.standing).toMatchObject({ state: "up", ticked: true });
    // Not sent yet: it has no number, and the dev site doesn't draw it.
    expect(by("a.jpg")?.standing).not.toHaveProperty("staged");
    expect(by("b.jpg")?.standing).toMatchObject({ state: "off", ticked: false, off: "unticked" });
    expect(by("c.jpg")?.standing).toMatchObject({ state: "off", ticked: false });
    expect(by("notes.pdf")?.outOf).toBe("kind");
    expect(by("a.jpg")).not.toHaveProperty("outOf");
    expect(media.counts).toMatchObject({ ticked: 1, up: 1 });
    expect(media).not.toHaveProperty("unchecked");
  });

  test("shows each picture as held edits make it, says what is too small, and lists the rest", async () => {
    const d = scratch();
    putRecord(site, ANT, { kind: "album" });
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), {
      color: "#111111",
      width: 600,
      height: 400,
    });
    await photo(d, "tiny.jpg", good("2024:12:28 10:00:00"), {
      color: "#222222",
      width: 300,
      height: 200,
    });
    writeFileSync(join(d, ".DS_Store"), "");
    writeFileSync(join(d, ".hidden.jpg"), "not a picture");
    tickAll(ANT, d);
    const s = scanner();
    const held = [{ files: [join(d, "a.jpg")], set: { alt: "A seal" } }];
    const media = await albumMedia(
      s,
      checkLocal({ albums: { [ANT]: [{ path: d }] } }),
      ANT,
      side(s),
      {},
      held,
    );
    const by = (name: string) => media.pictures.find((p) => p.id.endsWith(`/${name}`));
    // The held words show, marked as held; the file's own facts stay as read.
    expect(by("a.jpg")?.view.alt).toBe("A seal");
    expect(by("a.jpg")?.from).toEqual({ alt: "held" });
    expect(by("a.jpg")?.facts.alt).toBe("A penguin");
    expect(by("tiny.jpg")).not.toHaveProperty("from");
    expect(by("tiny.jpg")?.standing.tooSmall).toBe(true);
    expect(by("a.jpg")?.standing).not.toHaveProperty("tooSmall");
    // A file the list doesn't show is counted, the Mac's own files apart.
    expect(media.skipped).toEqual({ count: 1, names: [".hidden.jpg"] });
    expect(media.ticked.stamp).not.toBe("");
  });

  test("an album that couldn't be checked says why, and marks no picture", async () => {
    const d = scratch();
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
    const id = "studio/albums/not-yet";
    const s = scanner();
    const media = await albumMedia(s, checkLocal({ albums: { [id]: [{ path: d }] } }), id, side(s));
    expect(media.unchecked).toEqual({ reason: "it has no record yet", noRecord: true });
    expect(media.pictures[0]).not.toHaveProperty("outOf");
    // A client gallery that can't be read says what went wrong.
    const failing: Scanner = { ...s, gallery: () => Promise.reject(new Error("no bucket")) };
    // The app hands the album's read the same reader the scan uses, so both fail as one.
    const lee = await albumMedia(
      failing,
      checkLocal({ albums: { [LEE]: [{ path: d }] } }),
      LEE,
      side(failing),
    );
    expect(lee.unchecked).toEqual({ reason: "no bucket" });
    expect(shown(lee.pictures).map(([name]) => name)).toEqual(["a.jpg"]);
    // With no folder here to scan, the read still answers, and still says why.
    const bare = await albumMedia(failing, checkLocal({ albums: {} }), LEE, side(failing));
    expect(bare).toMatchObject({ pictures: [], unchecked: { reason: "no bucket" } });
    // A record that can't be read: why, as its own read says it.
    putRecord(site, ANT, { kind: "album", files: [{ n: 1 }] } as never);
    const d2 = scratch();
    await photo(d2, "b.jpg", good("2024:12:28 10:00:00"), { color: "#222222" });
    const ant = await albumMedia(
      s,
      checkLocal({ albums: { [ANT]: [{ path: d }, { path: d2 }] } }),
      ANT,
      {
        records: [],
        gallery: s.gallery,
      },
    );
    // Short: the file and the first thing wrong, not every allowed value.
    expect(ant.unchecked?.reason).toBe(
      `can't read its record file (src/content/${ANT}/media.yaml: files.0.kind: Invalid option, and 3 more)`,
    );
    // The same problem from two folders is listed once.
    expect(new Set(ant.problems).size).toBe(ant.problems.length);
  });

  test("an album with no record yet has no cloud side", async () => {
    const s = scanner();
    const media = await albumMedia(s, checkLocal({}), "studio/albums/not-yet", side(s));
    expect(media.pictures).toEqual([]);
  });

  test("stops between folders", async () => {
    const stop = new AbortController();
    stop.abort(new Error("stopped"));
    const s = scanner();
    await expect(
      albumMedia(s, checkLocal({ albums: { [ANT]: [{ path: "/x" }] } }), ANT, side(s), {
        signal: stop.signal,
      }),
    ).resolves.toMatchObject({ pictures: [], offline: ["/x"] });
    const d = scratch();
    await expect(
      albumMedia(s, checkLocal({ albums: { [ANT]: [{ path: d }] } }), ANT, side(s), {
        signal: stop.signal,
      }),
    ).rejects.toThrow("stopped");
    // A folder is no album: only items are read.
    await expect(albumMedia(s, checkLocal({}), "/etc", side(s))).rejects.toThrow(
      "is not an item's page path",
    );
  });

  test("reads each folder once, leaving out a folder beneath that goes elsewhere, and only that", async () => {
    const d = scratch();
    for (const sub of ["Best", "Party", "Held"]) mkdirSync(join(d, sub));
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
    await photo(join(d, "Best"), "b.jpg", good("2024:12:28 10:00:00"), { color: "#222222" });
    await photo(join(d, "Party"), "c.jpg", good("2024:12:28 11:00:00"), { color: "#333333" });
    await photo(join(d, "Held"), "h.jpg", good("2024:12:28 12:00:00"), { color: "#444444" });
    const local = checkLocal({
      albums: {
        [ANT]: [{ path: d }, { path: join(d, "Best") }],
        [LEE]: [{ path: join(d, "Party") }],
      },
    });
    const s = scanner();
    const names = async (id: string): Promise<string[]> =>
      (await albumMedia(s, local, id, side(s))).pictures.map((p) =>
        p.id.slice(p.id.lastIndexOf("/") + 1),
      );
    // A folder beneath that is attached to nothing goes with the folder it is in.
    expect(await names(ANT)).toEqual(["a.jpg", "b.jpg", "h.jpg"]);
    expect(await names(LEE)).toEqual(["c.jpg"]);
  });
});

describe("the cloud's facts", { tags: ["smoke"] }, () => {
  test("come from a record's file, with no exact spot", () => {
    expect(
      recordFacts(
        imageEntry(1, {
          taken: "2024-12-28T09:00:00",
          title: "Ice",
          headline: "Ice!",
          caption: "Cold",
          creator: "Mark Kurtz",
          credit: "Photo by Mark",
          copyright: "© 2024",
          release: "not needed",
          place: { town: "Ushuaia", state: "TdF", pin: [-54.8, -68.3] },
          tags: { who: ["Family|Ana", "Family|Ben"], scene: ["Ice"] },
        }) as never,
      ),
    ).toEqual({
      taken: "2024-12-28 09:00:00",
      town: "Ushuaia",
      state: "TdF",
      title: "Ice",
      headline: "Ice!",
      caption: "Cold",
      alt: "A penguin on a rock",
      creator: "Mark Kurtz",
      credit: "Photo by Mark",
      copyright: "© 2024",
      release: "not needed",
      who: ["Family|Ana", "Family|Ben"],
      what: [],
      scene: ["Ice"],
      keywords: [],
    });
    expect(photoFacts({ id: "p", taken: "", w: 1, h: 1 } as never)).toEqual({
      who: [],
      what: [],
      scene: [],
      keywords: [],
    });
  });
});
