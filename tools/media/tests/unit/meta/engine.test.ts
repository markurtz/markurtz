// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The fix engine on real files: reading with sidecars, filling times and places, pairing, and
// writing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import {
  fileNumberOf,
  FIX_KINDS,
  type FixOptions,
  inRounds,
  MAX_ROUNDS,
  type Plan,
  planFix,
  readFiles,
  Settle,
  sidecarOf,
  writePlan,
} from "../../../src/meta/engine.ts";
import { InputError } from "../../../src/shared/job.ts";
import { Gazetteer, NEAR_DEFAULT, parseGpx } from "../../../src/meta/places.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import {
  CAMERA,
  FIXTURES,
  other,
  pdf,
  picture,
  raw,
  scratch,
  sidecar,
  tagsOf,
  video,
} from "../../helpers/media.ts";

const tool = new ExifTool();
afterAll(() => tool.close());
const gazetteer = new Gazetteer(tool);
/** A Timeline's zone for a whole day of December 2024. */
const day = (d0: number, minutes: number) => ({
  from: Date.UTC(2024, 11, d0),
  to: Date.UTC(2024, 11, d0 + 1) - 1,
  minutes,
});

const TRACK = { points: parseGpx(readFileSync(join(FIXTURES, "track.gpx"), "utf8")), zones: [] };
const options = (more: Partial<FixOptions> = {}): FixOptions => ({
  only: new Set(FIX_KINDS),
  track: { points: [], zones: [] },
  near: NEAR_DEFAULT,
  tags: [],
  ...more,
});
const time = (t: string, sub?: string) => ({
  "ExifIFD:DateTimeOriginal": t,
  ...(sub ? { "ExifIFD:SubSecTimeOriginal": sub } : {}),
});
const changesOf = (plan: Plan, name: string): Record<string, string> =>
  Object.fromEntries(plan.changes.filter((c) => c.file.endsWith(name)).map((c) => [c.field, c.to]));
const fix = async (files: string[], more: Partial<FixOptions> = {}): Promise<Plan> =>
  planFix((await readFiles(tool, files)).reads, options(more), gazetteer);

const placedAt = (lat: number, lon: number) => ({
  ...time("2024:12:24 10:00:00"),
  "ExifIFD:OffsetTimeOriginal": "-03:00",
  "GPS:GPSLatitude": Math.abs(lat),
  "GPS:GPSLatitudeRef": lat < 0 ? "S" : "N",
  "GPS:GPSLongitude": Math.abs(lon),
  "GPS:GPSLongitudeRef": lon < 0 ? "W" : "E",
});

describe("engine", { tags: ["sanity"] }, () => {
  test("reads RAW files with their Lightroom sidecars, and leaves other files", async () => {
    const d = scratch();
    const cr3 = raw(d, "IMG_0001.CR3", {
      ...CAMERA,
      ...time("2024:12:24 10:05:00", "25"),
      "XMP-xmp:Rating": 1,
    });
    const xmp = sidecar(d, "IMG_0001.xmp");
    const lone = raw(d, "IMG_0009.CR3");
    const print = other(d, "part.3mf");
    expect(sidecarOf(cr3)).toBe(xmp);
    expect(sidecarOf(lone)).toBeUndefined();
    const { reads, skipped } = await readFiles(tool, [cr3, xmp, lone, print]);
    expect(skipped).toEqual([print]);
    const r = reads.find((x) => x.info.file === cr3);
    expect(r?.info.sidecar).toBe(xmp);
    expect(r?.facts).toMatchObject({
      rating: 4,
      label: "Green",
      what: ["Birds|Penguin"],
      taken: "2024-12-24 10:05:00.25",
    });
    expect(r?.sources.rating).toBe("sidecar XMP-xmp:Rating");
    expect(r?.info.tree).toEqual(["What|Birds|Penguin", "Places|Antarctica"]);
    const bare = raw(d, "IMG_0010.CR3", { "XMP-lr:HierarchicalSubject": "What|Seal" });
    writeFileSync(
      join(d, "IMG_0010.xmp"),
      readFileSync(xmp, "utf8").replace(
        /<lr:hierarchicalSubject>[\s\S]*<\/lr:hierarchicalSubject>/,
        "",
      ),
    );
    const again = await readFiles(tool, [bare]);
    expect(again.reads[0]?.info.tree).toEqual(["What|Seal"]);
  });

  test("a trip: the track places photos, finds the zone, and originals get their exports' facts", async () => {
    const d = scratch();
    const o = join(d, "originals");
    const e = join(d, "exports");
    mkdirSync(o);
    mkdirSync(e);
    const files = [
      raw(o, "IMG_0001.CR3", { ...CAMERA, ...time("2024:12:24 10:05:00", "25") }),
      sidecar(o, "IMG_0001.xmp"),
      raw(o, "IMG_0002.CR3", { ...CAMERA, ...time("2024:12:24 10:20:00", "50") }),
      await picture(e, "Ushuaia-1.jpg", {
        ...CAMERA,
        ...time("2024:12:24 10:20:00", "50"),
        "XMP-dc:Title": "Harbor",
      }),
      await picture(e, "IMG_0001.jpg", { ...CAMERA, ...time("2024:12:24 10:05:00", "25") }),
      await picture(e, "IMG_0003.jpg", {
        ...time("2024:12:24 10:40:00"),
        "ExifIFD:OffsetTimeOriginal": "-03:00",
      }),
      video(e, "clip.mp4", { "QuickTime:CreateDate": "2024:12:24 13:30:00" }),
    ];
    const plan = await fix(files, { track: TRACK });
    expect(plan.planned).toHaveLength(4);
    expect(changesOf(plan, "exports/IMG_0001.jpg")).toMatchObject({
      zone: "-03:00",
      town: "Ushuaia",
      countryCode: "AR",
      rating: "4",
      label: "Green",
      what: "Birds|Penguin",
    });
    expect(changesOf(plan, "originals/IMG_0002.CR3")).toMatchObject({
      title: "Harbor",
      zone: "-03:00",
    });
    expect(changesOf(plan, "exports/clip.mp4")).toMatchObject({
      taken: "2024-12-24 10:30:00",
      zone: "-03:00",
      lat: "-54.8085",
      lon: "-68.3025",
    });
    // Each guess with its round, the chain of reasons a file's facts came by.
    expect(
      plan.guesses
        .filter((g) => g.file.endsWith("clip.mp4"))
        .map((g) => [g.round, g.facts.join(), g.reason]),
    ).toEqual([
      [1, "place", "from the track at its time"],
      [1, "zone", "the time zone where it was taken (America/Argentina/Ushuaia)"],
    ]);
    expect(plan.guesses.filter((g) => g.facts.includes("zone") && !g.round)).toHaveLength(2);
    expect(plan.rounds).toBe(2);
    expect(plan.conflicts).toEqual([]);
    expect(plan.gaps.map((g) => g.facts)).toEqual([["alt"], ["alt"], ["alt"], ["alt"]]);

    const { written, failed } = await writePlan(tool, plan, false);
    expect(failed).toEqual([]);
    expect(written).toBe(plan.writes.length);
    expect(
      tagsOf(join(o, "IMG_0001.xmp"), "-XMP-photoshop:City", "-XMP-exif:DateTimeOriginal"),
    ).toMatchObject({
      "XMP-photoshop:City": "Ushuaia",
      "XMP-exif:DateTimeOriginal": "2024:12:24 10:05:00.25-03:00",
    });
    expect(tagsOf(join(e, "clip.mp4"), "-Keys:CreationDate")["Keys:CreationDate"]).toBe(
      "2024:12:24 10:30:00-03:00",
    );
    const second = await fix(files, { track: TRACK });
    expect(second.changes).toEqual([]);
  });

  test("a camera clock an hour off, set right from the track", async () => {
    const d = scratch();
    const files = [
      await picture(d, "a.jpg", {
        ...time("2024:12:24 12:05:00"),
        "ExifIFD:OffsetTimeOriginal": "-03:00",
      }),
      await picture(d, "b.jpg", {
        ...time("2024:12:24 12:35:00"),
        "ExifIFD:OffsetTimeOriginal": "-03:00",
      }),
    ];
    const plan = await fix(files, { track: TRACK });
    expect(changesOf(plan, "a.jpg")).toMatchObject({
      taken: "2024-12-24 10:05:00",
      town: "Ushuaia",
    });
    expect(plan.guesses[0]?.reason).toBe(
      "the camera clock looks -2h off: the track fits only after moving it",
    );
    const given = await fix(files, { track: TRACK, shiftMs: -7_200_000 });
    expect(given.guesses.filter((g) => g.facts.includes("taken"))).toEqual([]);
    expect(changesOf(given, "b.jpg").taken).toBe("2024-12-24 10:35:00");
  });

  test("a video that kept only UTC, given a zone, is moved with the camera clock", async () => {
    const d = scratch();
    const zoned = { "ExifIFD:OffsetTimeOriginal": "-03:00" };
    const files = [
      await picture(d, "a.jpg", { ...time("2024:12:24 12:05:00"), ...zoned }),
      await picture(d, "b.jpg", { ...time("2024:12:24 12:35:00"), ...zoned }),
      video(d, "v.mov", { "QuickTime:CreateDate": "2024:12:24 15:20:00" }),
    ];
    const plan = await fix(files, { track: TRACK, zone: "-03:00" });
    expect(changesOf(plan, "v.mov")).toMatchObject({
      taken: "2024-12-24 10:20:00",
      zone: "-03:00",
    });
    expect(changesOf(plan, "a.jpg").taken).toBe("2024-12-24 10:05:00");
  });

  test("a zone, a shift, neighbors and a town by name, in that order", async () => {
    const d = scratch();
    const placed = {
      "GPS:GPSLatitude": 54.8,
      "GPS:GPSLatitudeRef": "S",
      "GPS:GPSLongitude": 68.3,
      "GPS:GPSLongitudeRef": "W",
    };
    const files = [
      await picture(d, "a.jpg", { ...time("2024:12:24 10:00:00"), ...placed }),
      await picture(d, "b.jpg", { ...time("2024:12:24 10:10:00") }),
      await picture(d, "c.jpg", { ...time("2024:12:24 18:00:00") }),
      await picture(d, "d.jpg"),
      video(d, "v.mov", { "QuickTime:CreateDate": "2024:12:24 21:00:00" }),
    ];
    const plan = await fix(files, {
      zone: "America/Argentina/Ushuaia",
      shiftMs: 60_000,
      place: {
        name: "Puerto Williams",
        lat: -54.9335,
        lon: -67.6095,
        town: "Puerto Williams",
        country: "Chile",
        countryCode: "CL",
      },
    });
    expect(changesOf(plan, "a.jpg")).toMatchObject({
      taken: "2024-12-24 10:01:00",
      zone: "-03:00",
      town: "Ushuaia",
    });
    expect(changesOf(plan, "b.jpg")).toMatchObject({ lat: "-54.8", town: "Ushuaia" });
    expect(changesOf(plan, "c.jpg")).toMatchObject({
      lat: "-54.9335",
      town: "Puerto Williams",
      country: "Chile",
      state: "Region of Magallanes",
    });
    expect(changesOf(plan, "v.mov")).toMatchObject({
      taken: "2024-12-24 18:01:00",
      zone: "-03:00",
      town: "Puerto Williams",
    });
    expect(plan.guesses.map((g) => `${g.file.split("/").at(-1)}: ${g.reason}`)).toEqual([
      "b.jpg: from a.jpg, 10 min before",
      "c.jpg: the center of Puerto Williams, the town given",
      "d.jpg: the center of Puerto Williams, the town given",
      "v.mov: the center of Puerto Williams, the town given",
    ]);
    expect(plan.gaps.find((g) => g.file.endsWith("d.jpg"))?.facts).toEqual([
      "taken",
      "zone",
      "alt",
    ]);
  });

  test("towns: a far one lends only its region and country, and none past 250 km", async () => {
    const d = scratch();
    const files = [
      await picture(d, "near.jpg", placedAt(-54.6, -68.3)),
      await picture(d, "region.jpg", placedAt(-54.7, -64.2)),
      await picture(d, "sea.jpg", placedAt(-64.8, -63.5)),
      await picture(d, "kept.jpg", { ...placedAt(-54.8, -68.3), "XMP-photoshop:City": "My town" }),
    ];
    const plan = await fix(files);
    expect(changesOf(plan, "near.jpg").town).toBe("Ushuaia");
    expect(plan.guesses.map((g) => g.reason)).toEqual(["Ushuaia is the nearest town, 23 km away"]);
    expect(changesOf(plan, "region.jpg").town).toBeUndefined();
    expect(changesOf(plan, "region.jpg").country).toBe("Argentina");
    expect(changesOf(plan, "sea.jpg")).toEqual({});
    expect(plan.gaps.find((g) => g.file.endsWith("sea.jpg"))?.facts).toEqual(["town", "alt"]);
    expect(changesOf(plan, "kept.jpg").town).toBeUndefined();
  });

  test("--only, tags and words, PDFs and format problems", async () => {
    const d = scratch();
    const files = [
      await picture(d, "a.jpg", {
        ...time("2024:12:24 10:00:00"),
        "XMP-lr:HierarchicalSubject": "What|Seal",
      }),
      pdf(d, "paper.pdf"),
      await picture(d, "shot.png", {}, true),
      raw(d, "lone.CR3"),
    ];
    writeFileSync(join(d, "fake.jpg"), readFileSync(files[2] as string));
    files.push(join(d, "fake.jpg"));
    const plan = await fix(files, {
      only: new Set(["tags", "words", "format"]),
      zone: "-03:00",
      tags: [
        { group: "what", name: "Penguin" },
        { group: "keywords", name: "ice" },
      ],
      title: "Title",
      caption: "Caption",
      alt: "Alt",
    });
    expect(changesOf(plan, "a.jpg")).toEqual({
      what: "Seal; Penguin",
      keywords: "ice",
      title: "Title",
      caption: "Caption",
      alt: "Alt",
    });
    expect(changesOf(plan, "paper.pdf")).toMatchObject({ author: "Mark Kurtz", title: "Title" });
    expect(changesOf(plan, "shot.png")["color space"]).toBe("sRGB");
    expect(plan.problems.map((p) => `${p.file.split("/").at(-1)} ${p.problem}`)).toEqual([
      "fake.jpg is really PNG: rename it to .png",
      "lone.CR3 is a RAW file with no export: export it from Lightroom (sync never uploads RAW)",
    ]);
    const words = await fix([files[1] as string], { only: new Set(["words"]) });
    expect(words.gaps[0]?.facts).toEqual(["title"]);
    expect(words.changes).toEqual([]);
  });

  test("writes keep a backup when asked, write sidecars, and name the files that fail", async () => {
    const d = scratch();
    const files = [
      await picture(d, "a.jpg", time("2024:12:24 10:00:00")),
      raw(d, "IMG_1.CR3", time("2024:12:24 11:00:00")),
      sidecar(d, "IMG_1.xmp"),
      await picture(d, "b.jpg", time("2024:12:24 12:00:00")),
    ];
    const plan = await fix(files, { only: new Set(["words"]), alt: "Alt" });
    const keep = [files[2], files[3]].map((f) => readFileSync(f as string));
    writeFileSync(files[2] as string, "not xmp");
    writeFileSync(files[3] as string, "not a jpeg");
    const { written, failed } = await writePlan(tool, plan, false);
    expect(written).toBe(1);
    expect(failed.map((f) => f.file.split("/").at(-1))).toEqual(["b.jpg", "IMG_1.xmp"]);
    expect(failed[0]?.error).toMatch(/JPEG|JPG/);
    writeFileSync(files[2] as string, keep[0] as Buffer);
    writeFileSync(files[3] as string, keep[1] as Buffer);
    const ok = await writePlan(tool, plan, true);
    expect(ok.failed).toEqual([]);
    expect(existsSync(`${files[3] as string}_original`)).toBe(true);
    expect(
      tagsOf(files[2] as string, "-XMP-iptcCore:AltTextAccessibility")[
        "XMP-iptcCore:AltTextAccessibility"
      ],
    ).toBe("Alt");
  });
});

describe("rounds", { tags: ["sanity"] }, () => {
  const PHONE = { "IFD0:Make": "Apple", "IFD0:Model": "iPhone 16 Pro" };
  const ushuaia = {
    "GPS:GPSLatitude": 54.8,
    "GPS:GPSLatitudeRef": "S",
    "GPS:GPSLongitude": 68.3,
    "GPS:GPSLongitudeRef": "W",
  };

  test("a place from the next file number first, then its zone and time from the place", async () => {
    const d = scratch();
    // The camera kept its home zone, -05:00, and placed only its first photo.
    const home = { ...CAMERA, "ExifIFD:OffsetTimeOriginal": "-05:00" };
    const files = [
      await picture(d, "IMG_0100.jpg", { ...home, ...time("2024:12:24 08:00:00"), ...ushuaia }),
      await picture(d, "IMG_0101.jpg", { ...home, ...time("2024:12:24 08:05:00") }),
    ];
    const plan = await fix(files, { rezone: true });
    expect(changesOf(plan, "IMG_0101.jpg")).toMatchObject({
      lat: "-54.8",
      zone: "-03:00",
      taken: "2024-12-24 10:05:00",
      town: "Ushuaia",
    });
    expect(
      plan.guesses.filter((g) => g.file.endsWith("IMG_0101.jpg")).map((g) => [g.round, g.reason]),
    ).toEqual([
      [1, "the same camera's from IMG_0100.jpg, 1 file before"],
      [1, "the time zone where it was taken (America/Argentina/Ushuaia)"],
    ]);
    // Without rezone, a zone the file has stays.
    expect(changesOf(await fix(files), "IMG_0101.jpg").zone).toBeUndefined();
  });

  test("only a place a file knows, or the track gives it, is lent on", async () => {
    const d = scratch();
    const files = [
      await picture(d, "IMG_0100.jpg", { ...CAMERA, ...time("2024:12:24 08:00:00"), ...ushuaia }),
      await picture(d, "IMG_0109.jpg", { ...CAMERA, ...time("2024:12:24 20:00:00") }),
      await picture(d, "IMG_0118.jpg", { ...CAMERA, ...time("2024:12:25 08:00:00") }),
    ];
    const plan = await fix(files, { near: { ms: 60_000, meters: 2000, files: 10 } });
    // 0109 is 9 files from 0100, so it takes its place; 0118 is 9 from 0109 alone, a guess.
    expect(changesOf(plan, "IMG_0109.jpg").lat).toBe("-54.8");
    expect(changesOf(plan, "IMG_0118.jpg").lat).toBeUndefined();
    expect(plan.conflicts).toEqual([]);
  });

  test("a zone from the Timeline's offsets, and clocks set by a pair of photos", async () => {
    const d = scratch();
    // Years of spans: only those near the picture's day are tried, the earliest that holds wins.
    const timeline = {
      points: [],
      zones: [
        day(1, 60),
        { from: Date.UTC(2024, 11, 24, 12), to: Date.UTC(2024, 11, 24, 14), minutes: -180 },
        day(26, 0),
        day(28, 540),
      ],
    };
    const zoneless = await picture(d, "z.jpg", time("2024:12:24 10:30:00"));
    expect(changesOf(await fix([zoneless], { track: timeline }), "z.jpg").zone).toBe("-03:00");

    const zoned = { "ExifIFD:OffsetTimeOriginal": "-03:00" };
    const cam = await picture(d, "IMG_0001.jpg", {
      ...CAMERA,
      ...zoned,
      ...time("2024:12:24 12:05:00"),
    });
    const later = await picture(d, "IMG_0002.jpg", {
      ...CAMERA,
      ...zoned,
      ...time("2024:12:24 12:35:00"),
    });
    const phone = await picture(d, "phone.jpg", {
      ...PHONE,
      ...zoned,
      ...time("2024:12:24 10:05:00"),
    });
    const plan = await fix([cam, later, phone], { pairs: [{ camera: cam, phone }] });
    expect(changesOf(plan, "IMG_0002.jpg").taken).toBe("2024-12-24 10:35:00");
    expect(changesOf(plan, "phone.jpg").taken).toBeUndefined();
    expect(plan.guesses[0]?.reason).toBe(
      "its camera's clock is +2h off, by the pair of photos given",
    );
    await expect(
      fix([cam, zoneless], { pairs: [{ camera: cam, phone: zoneless }] }),
    ).rejects.toThrow(InputError);
  });

  test("a time zone that changes in the night is read at the picture's moment", async () => {
    const d = scratch();
    const newYork = {
      "GPS:GPSLatitude": 40.7128,
      "GPS:GPSLatitudeRef": "N",
      "GPS:GPSLongitude": 74.006,
      "GPS:GPSLongitudeRef": "W",
    };
    // 07:30 UTC, the morning the clocks went forward there: 03:30 EDT.
    const f = await picture(d, "dst.jpg", {
      ...time("2024:03:10 01:30:00"),
      "ExifIFD:OffsetTimeOriginal": "-06:00",
      ...newYork,
    });
    const plan = await fix([f], { rezone: true });
    expect(changesOf(plan, "dst.jpg")).toMatchObject({
      zone: "-04:00",
      taken: "2024-03-10 03:30:00",
    });
    // The moment is known, so its zone is right the first time: one round sets it, one finds
    // nothing more.
    expect(plan.rounds).toBe(2);
  });

  test("in the hour a fall-back repeats, a place's zone is the one at the picture's moment", async () => {
    const d = scratch();
    // 06:30 UTC on 3 November 2024 is 01:30 in New York the second time, under -05:00.
    const f = await picture(d, "fall.jpg", {
      ...time("2024:11:03 06:30:00"),
      "ExifIFD:OffsetTimeOriginal": "+00:00",
      "GPS:GPSLatitude": 40.7128,
      "GPS:GPSLatitudeRef": "N",
      "GPS:GPSLongitude": 74.006,
      "GPS:GPSLongitudeRef": "W",
    });
    const plan = await fix([f], { rezone: true });
    expect(changesOf(plan, "fall.jpg")).toMatchObject({
      zone: "-05:00",
      taken: "2024-11-03 01:30:00",
    });
  });

  test("a value coming back is a conflict, and rounds that never settle stop", async () => {
    const settle = new Settle();
    const facts: { zone?: string } = { zone: "-03:00" };
    const owner = {};
    expect(settle.set(owner, "a.jpg", facts, { zone: "-04:00" })).toBe(true);
    expect(settle.set(owner, "a.jpg", facts, { zone: "-04:00" })).toBe(false);
    expect(settle.set(owner, "a.jpg", facts, { zone: "-03:00" })).toBe(false);
    expect(settle.set(owner, "a.jpg", facts, { zone: "-03:00" })).toBe(false);
    expect(settle.conflicts).toEqual([
      { file: "a.jpg", fact: "zone", values: ["-03:00", "-04:00"] },
    ]);
    expect(facts.zone).toBe("-04:00");

    const runs: [number, boolean][] = [];
    const never = new Settle();
    expect(
      await inRounds(async (n, fallback) => (runs.push([n, fallback]), true), true, never),
    ).toBe(MAX_ROUNDS * 2);
    // The fallback gets rounds of its own, even when the rounds before it never settled.
    expect(runs.filter(([, fallback]) => fallback)).toHaveLength(MAX_ROUNDS);
    expect(never.conflicts.map((c) => c.fact)).toEqual(["rounds"]);
    // Settling on the last round is no conflict, and the fallback still runs after it.
    const late = new Settle();
    const went: boolean[] = [];
    expect(
      await inRounds(
        async (n, fallback) => (went.push(fallback), !fallback && n < MAX_ROUNDS),
        true,
        late,
      ),
    ).toBe(MAX_ROUNDS + 1);
    expect(went.at(-1)).toBe(true);
    expect(late.conflicts).toEqual([]);
    const calm = new Settle();
    const seen: boolean[] = [];
    expect(await inRounds(async (_n, fallback) => (seen.push(fallback), false), true, calm)).toBe(
      2,
    );
    expect(seen).toEqual([false, true]);
    expect(calm.conflicts).toEqual([]);
  });

  test("file numbers and cameras", () => {
    expect(fileNumberOf("/a/IMG_0412.CR3")).toBe(412);
    expect(fileNumberOf("/a/2024-12-24 trip 7.jpg")).toBe(7);
    expect(fileNumberOf("/a/sunset.jpg")).toBeUndefined();
  });
});
