// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The fix engine on real files: reading with sidecars, filling times and places, pairing, and
// writing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, onTestFinished, test } from "vitest";
import type { Outline } from "../../../src/meta/geo.ts";
import { GeoNamesService } from "../../../src/meta/online.ts";
import { siteDir } from "../../../src/shared/site.ts";
import {
  fileNumberOf,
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
import { Gazetteer, NEAR_DEFAULT, parseGpx } from "../../../src/meta/places.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import {
  CAMERA,
  FIXTURES,
  hdrPhoto,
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
/** The site's own country outlines. */
const OUTLINES = JSON.parse(
  readFileSync(join(siteDir(), "src/assets/map/countries.json"), "utf8"),
) as Outline[];
/** A Timeline's zone for a whole day of December 2024. */
const day = (d0: number, minutes: number) => ({
  from: Date.UTC(2024, 11, d0),
  to: Date.UTC(2024, 11, d0 + 1) - 1,
  minutes,
});

const TRACK = { points: parseGpx(readFileSync(join(FIXTURES, "track.gpx"), "utf8")), zones: [] };
const options = (more: Partial<FixOptions> = {}): FixOptions => ({
  only: new Set(["times", "places"]),
  track: { points: [], zones: [] },
  near: NEAR_DEFAULT,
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

  // Seven files made, read and written by exiftool, twice: near the default limit on a busy machine.
  test(
    "a trip: the track places photos and finds the zone, for originals and exports alike",
    { timeout: 20_000 },
    async () => {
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
      });
      // A fill is about times and places: the sidecar's rating and tags stay where they are.
      expect(changesOf(plan, "exports/IMG_0001.jpg").rating).toBeUndefined();
      expect(changesOf(plan, "originals/IMG_0002.CR3")).toMatchObject({ zone: "-03:00" });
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

      const { written, failed } = await writePlan(tool, plan);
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
    },
  );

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
  });

  test("each camera's clock is fitted by itself: one that is off doesn't move another's right times", async () => {
    const d = scratch();
    const shot = (name: string, model: string, at: string) =>
      picture(d, name, {
        ...time(`2024:12:24 ${at}`),
        "ExifIFD:OffsetTimeOriginal": "-03:00",
        "IFD0:Make": "Canon",
        "IFD0:Model": model,
      });
    // Four from a camera two hours ahead, and one from a camera that is right.
    const files = [
      await shot("a1.jpg", "EOS R5", "12:05:00"),
      await shot("a2.jpg", "EOS R5", "12:15:00"),
      await shot("a3.jpg", "EOS R5", "12:25:00"),
      await shot("a4.jpg", "EOS R5", "12:35:00"),
      await shot("b1.jpg", "EOS R8", "10:10:00"),
    ];
    const plan = await fix(files, { track: TRACK });
    expect(changesOf(plan, "a1.jpg").taken).toBe("2024-12-24 10:05:00");
    expect(changesOf(plan, "a4.jpg").taken).toBe("2024-12-24 10:35:00");
    expect(changesOf(plan, "b1.jpg").taken).toBeUndefined();
    expect(changesOf(plan, "b1.jpg")).toMatchObject({ town: "Ushuaia" });
  });

  test("two cameras with as many pictures each: the one that is off is still set right", async () => {
    const d = scratch();
    const shot = (name: string, model: string, at: string) =>
      picture(d, name, {
        ...time(`2024:12:24 ${at}`),
        "ExifIFD:OffsetTimeOriginal": "-03:00",
        "IFD0:Model": model,
      });
    const files = [
      await shot("a1.jpg", "EOS R5", "12:05:00"),
      await shot("a2.jpg", "EOS R5", "12:35:00"),
      await shot("b1.jpg", "EOS R8", "10:10:00"),
      await shot("b2.jpg", "EOS R8", "10:40:00"),
    ];
    const plan = await fix(files, { track: TRACK });
    expect(changesOf(plan, "a1.jpg").taken).toBe("2024-12-24 10:05:00");
    expect(changesOf(plan, "b2.jpg").taken).toBeUndefined();
  });

  test("a film that kept UTC and a zone moves with its camera's clock", async () => {
    const d = scratch();
    const zoned = { "ExifIFD:OffsetTimeOriginal": "-03:00" };
    const files = [
      await picture(d, "a.jpg", { ...time("2024:12:24 12:05:00"), ...zoned }),
      await picture(d, "b.jpg", { ...time("2024:12:24 12:35:00"), ...zoned }),
      video(d, "v.mov", { "QuickTime:CreateDate": "2024:12:24 15:20:00" }),
    ];
    const { reads } = await readFiles(tool, files);
    // Its zone, as a film's own offset tag gives it, with no local time of its own.
    const film = reads.find((r) => r.info.file.endsWith("v.mov")) as (typeof reads)[number];
    (film.facts as { zone?: string }).zone = "-03:00";
    const plan = await planFix(reads, options({ track: TRACK }), gazetteer);
    expect(changesOf(plan, "v.mov").taken).toBe("2024-12-24 10:20:00");
    expect(changesOf(plan, "a.jpg").taken).toBe("2024-12-24 10:05:00");
  });

  test("neighbors in time lend their place, and a zone comes from the place", async () => {
    const d = scratch();
    const placed = {
      "GPS:GPSLatitude": 54.8,
      "GPS:GPSLatitudeRef": "S",
      "GPS:GPSLongitude": 68.3,
      "GPS:GPSLongitudeRef": "W",
    };
    const zoned = { "ExifIFD:OffsetTimeOriginal": "-03:00" };
    const files = [
      await picture(d, "a.jpg", { ...time("2024:12:24 10:00:00"), ...zoned, ...placed }),
      await picture(d, "b.jpg", { ...time("2024:12:24 10:10:00"), ...zoned }),
      await picture(d, "c.jpg", { ...time("2024:12:24 18:00:00"), ...zoned }),
      await picture(d, "d.jpg", time("2024:12:24 11:00:00")),
    ];
    const plan = await fix(files);
    expect(changesOf(plan, "a.jpg")).toMatchObject({ town: "Ushuaia" });
    expect(changesOf(plan, "b.jpg")).toMatchObject({ lat: "-54.8", town: "Ushuaia" });
    expect(changesOf(plan, "c.jpg").lat).toBeUndefined();
    // With no zone it has no moment to be near anything by, so it stays unplaced.
    expect(changesOf(plan, "d.jpg")).toEqual({});
    expect(plan.guesses.map((g) => `${g.file.split("/").at(-1)}: ${g.reason}`)).toEqual([
      "b.jpg: from a.jpg, 10 min before",
    ]);
    expect(plan.gaps.find((g) => g.file.endsWith("c.jpg"))?.facts).toEqual(["place", "alt"]);
  });

  test("names: a town within 25 km, else the country its outline gives, offline", async () => {
    const d = scratch();
    const files = [
      await picture(d, "near.jpg", placedAt(-54.6, -68.3)),
      await picture(d, "region.jpg", placedAt(-48.6, -69.8)),
      await picture(d, "ice.jpg", placedAt(-77.8, 166.7)),
      await picture(d, "sea.jpg", placedAt(-58, -65)),
      await picture(d, "kept.jpg", { ...placedAt(-54.8, -68.3), "XMP-photoshop:City": "My town" }),
    ];
    gazetteer.outlines = () => OUTLINES;
    onTestFinished(() => {
      gazetteer.outlines = undefined;
    });
    const plan = await fix(files);
    expect(changesOf(plan, "near.jpg").town).toBe("Ushuaia");
    expect(plan.guesses.map((g) => g.reason)).toEqual([
      "Ushuaia is the nearest named place, 23 km away",
    ]);
    expect(changesOf(plan, "region.jpg").town).toBeUndefined();
    expect(changesOf(plan, "region.jpg").country).toBe("Argentina");
    expect(changesOf(plan, "ice.jpg")).toEqual({ country: "Antarctica" });
    expect(changesOf(plan, "sea.jpg")).toEqual({});
    expect(plan.gaps.find((g) => g.file.endsWith("sea.jpg"))?.facts).toEqual(["town", "alt"]);
    expect(changesOf(plan, "kept.jpg").town).toBeUndefined();
  });

  test("names: the place service's named place, asked once a spot", async () => {
    const d = scratch();
    const files = [
      await picture(d, "neko.jpg", placedAt(-64.84, -62.53)),
      await picture(d, "neko2.jpg", placedAt(-64.841, -62.531)),
    ];
    const asked: string[] = [];
    gazetteer.online = new GeoNamesService({
      account: () => "someone",
      file: join(scratch(), "names.json"),
      fetch: (async (url: string) => {
        asked.push(url);
        return Response.json({
          geonames: [
            {
              name: "Neko Harbor",
              lat: "-64.8383",
              lng: "-62.5327",
              fcode: "HBR",
              fcl: "H",
              countryName: "Antarctica",
              countryCode: "AQ",
            },
          ],
        });
      }) as typeof fetch,
    });
    onTestFinished(() => {
      gazetteer.online = undefined;
    });
    const plan = await fix(files);
    expect(changesOf(plan, "neko.jpg")).toMatchObject({
      location: "Neko Harbor",
      country: "Antarctica",
      countryCode: "AQ",
    });
    expect(changesOf(plan, "neko.jpg").town).toBeUndefined();
    expect(changesOf(plan, "neko2.jpg").location).toBe("Neko Harbor");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("lat=-64.84&lng=-62.53");
  });

  test("a fill of places leaves times alone, and PDFs keep no time or place", async () => {
    const d = scratch();
    const files = [
      await picture(d, "a.jpg", {
        ...time("2024:12:24 10:00:00"),
        "GPS:GPSLatitude": 54.8,
        "GPS:GPSLatitudeRef": "S",
        "GPS:GPSLongitude": 68.3,
        "GPS:GPSLongitudeRef": "W",
      }),
      pdf(d, "paper.pdf"),
    ];
    const plan = await fix(files, { only: new Set(["places"]) });
    expect(changesOf(plan, "a.jpg")).toEqual({
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      countryCode: "AR",
    });
    expect(changesOf(plan, "paper.pdf")).toEqual({});
    expect(changesOf(await fix(files), "a.jpg").zone).toBe("-03:00");
  });

  test("writes go to sidecars, keep no backup, and name the files that fail", async () => {
    const d = scratch();
    const zoned = { "ExifIFD:OffsetTimeOriginal": "-03:00" };
    const ushuaia = {
      "GPS:GPSLatitude": 54.8,
      "GPS:GPSLatitudeRef": "S",
      "GPS:GPSLongitude": 68.3,
      "GPS:GPSLongitudeRef": "W",
    };
    const files = [
      await picture(d, "a.jpg", { ...time("2024:12:24 10:00:00"), ...zoned, ...ushuaia }),
      // Placed by a.jpg, ten minutes before: its place goes to its sidecar.
      raw(d, "IMG_1.CR3", { ...time("2024:12:24 10:10:00"), ...zoned }),
      sidecar(d, "IMG_1.xmp"),
      await picture(d, "b.jpg", { ...time("2024:12:24 12:00:00"), ...zoned, ...ushuaia }),
    ];
    const plan = await fix(files, { only: new Set(["places"]) });
    const keep = [files[2], files[3]].map((f) => readFileSync(f as string));
    writeFileSync(files[2] as string, "not xmp");
    writeFileSync(files[3] as string, "not a jpeg");
    const { written, failed } = await writePlan(tool, plan);
    expect(written).toBe(1);
    expect(failed.map((f) => f.file.split("/").at(-1))).toEqual(["b.jpg", "IMG_1.xmp"]);
    expect(failed[0]?.error).toMatch(/JPEG|JPG/);
    writeFileSync(files[2] as string, keep[0] as Buffer);
    writeFileSync(files[3] as string, keep[1] as Buffer);
    const progress: number[] = [];
    const ok = await writePlan(tool, plan, { progress: (n) => progress.push(n) });
    expect(ok.failed).toEqual([]);
    expect(progress).toEqual([1, 2, 3]);
    expect(existsSync(`${files[3] as string}_original`)).toBe(false);
    expect(tagsOf(files[2] as string, "-XMP-photoshop:City")["XMP-photoshop:City"]).toBe("Ushuaia");
    // A fault that is no Stop is thrown on, not said as stopped.
    const fault = new Error("disk gone");
    await expect(
      writePlan(tool, plan, {}, () => {
        throw fault;
      }),
    ).rejects.toBe(fault);
  });
});

describe("rounds", { tags: ["sanity"] }, () => {
  const ushuaia = {
    "GPS:GPSLatitude": 54.8,
    "GPS:GPSLatitudeRef": "S",
    "GPS:GPSLongitude": 68.3,
    "GPS:GPSLongitudeRef": "W",
  };
  const newYork = {
    "GPS:GPSLatitude": 40.7128,
    "GPS:GPSLatitudeRef": "N",
    "GPS:GPSLongitude": 74.006,
    "GPS:GPSLongitudeRef": "W",
  };

  test("a place from the next file number first, then its zone from the place", async () => {
    const d = scratch();
    // The camera kept no zone, and placed only its first photo.
    const files = [
      await picture(d, "IMG_0100.jpg", { ...CAMERA, ...time("2024:12:24 08:00:00"), ...ushuaia }),
      await picture(d, "IMG_0101.jpg", { ...CAMERA, ...time("2024:12:24 08:05:00") }),
    ];
    const plan = await fix(files);
    expect(changesOf(plan, "IMG_0101.jpg")).toMatchObject({
      lat: "-54.8",
      zone: "-03:00",
      town: "Ushuaia",
    });
    expect(changesOf(plan, "IMG_0101.jpg").taken).toBeUndefined();
    expect(
      plan.guesses.filter((g) => g.file.endsWith("IMG_0101.jpg")).map((g) => [g.round, g.reason]),
    ).toEqual([
      [1, "the same camera's from IMG_0100.jpg, 5 min before"],
      [1, "the time zone where it was taken (America/Argentina/Ushuaia)"],
    ]);
    // A zone the file has stays, even where the place says otherwise.
    const home = { ...CAMERA, "ExifIFD:OffsetTimeOriginal": "-05:00" };
    const kept = await picture(d, "IMG_0200.jpg", {
      ...home,
      ...time("2024:12:24 08:00:00"),
      ...ushuaia,
    });
    expect(changesOf(await fix([kept]), "IMG_0200.jpg").zone).toBeUndefined();
  });

  test("only a place a file knows, or the track gives it, is lent on", async () => {
    const d = scratch();
    const files = [
      await picture(d, "IMG_0100.jpg", { ...CAMERA, ...time("2024:12:24 08:00:00"), ...ushuaia }),
      await picture(d, "IMG_0109.jpg", { ...CAMERA, ...time("2024:12:24 09:00:00") }),
      await picture(d, "IMG_0118.jpg", { ...CAMERA, ...time("2024:12:24 10:00:00") }),
    ];
    const plan = await fix(files, { near: { ms: 60_000, meters: 2000, files: 10 } });
    // 0109 is 9 files from 0100, so it takes its place; 0118 is 9 from 0109 alone, a guess.
    expect(changesOf(plan, "IMG_0109.jpg").lat).toBe("-54.8");
    expect(changesOf(plan, "IMG_0118.jpg").lat).toBeUndefined();
    expect(plan.conflicts).toEqual([]);
  });

  test("a neighbor lends its place only on the same day and within hours", async () => {
    const d = scratch();
    // The evening's photo placed in Ushuaia; the next morning's, at sea, takes nothing from it,
    // and nor does one three hours later the same day.
    const files = [
      await picture(d, "IMG_0100.jpg", { ...CAMERA, ...time("2024:12:24 20:00:00"), ...ushuaia }),
      await picture(d, "IMG_0101.jpg", { ...CAMERA, ...time("2024:12:25 07:00:00") }),
      await picture(d, "IMG_0102.jpg", { ...CAMERA, ...time("2024:12:24 23:30:00") }),
    ];
    const plan = await fix(files);
    expect(changesOf(plan, "IMG_0101.jpg").lat).toBeUndefined();
    expect(changesOf(plan, "IMG_0102.jpg").lat).toBeUndefined();
    // Within two hours the same day, it lends, and says how far apart in time.
    const near = [
      files[0] as string,
      await picture(d, "IMG_0103.jpg", { ...CAMERA, ...time("2024:12:24 21:40:00") }),
    ];
    const lent = await fix(near);
    expect(changesOf(lent, "IMG_0103.jpg").lat).toBe("-54.8");
    expect(lent.guesses.find((g) => g.file.endsWith("IMG_0103.jpg"))?.reason).toBe(
      "the same camera's from IMG_0100.jpg, 1 h 40 min before",
    );
  });

  test("a zone from the Timeline's offsets", async () => {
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
  });

  test("a long Timeline span still holds after a short one that started later and ended", async () => {
    const d = scratch();
    // Spans are in the order they start: weeks at home hold the day, though an hour's span that
    // started later ended days before it.
    const timeline = {
      points: [],
      zones: [
        { from: Date.UTC(2024, 11, 1), to: Date.UTC(2024, 11, 25), minutes: -180 },
        { from: Date.UTC(2024, 11, 20), to: Date.UTC(2024, 11, 20, 2), minutes: 60 },
      ],
    };
    const zoneless = await picture(d, "z.jpg", time("2024:12:24 10:30:00"));
    expect(changesOf(await fix([zoneless], { track: timeline }), "z.jpg").zone).toBe("-03:00");
  });

  test("a zone a track fits is guessed only where the track's place there keeps it", async () => {
    const d = scratch();
    // Two days from Ushuaia across the Drake Passage, a point every 20 min: its middle is at sea,
    // and one picture with no zone fits it at almost any zone.
    const start = Date.UTC(2024, 11, 24, 0);
    const points = Array.from({ length: 145 }, (_, i) => ({
      at: start + i * 1_200_000,
      lat: -54.8 - i * 0.05,
      lon: -68.3 + i * 0.01,
    }));
    const zoneless = await picture(d, "GOPR1121.JPG", time("2024:12:24 07:00:00"));
    const zone = changesOf(
      await fix([zoneless], { track: { points, zones: [] } }),
      "GOPR1121.JPG",
    ).zone;
    // Never a zone nine hours from the place it puts the picture: Ushuaia's, or none.
    expect([undefined, "-03:00"]).toContain(zone);
  });

  test("a time zone that changes in the night is read at the film's moment", async () => {
    const d = scratch();
    // A placed photo at 07:10 UTC, the morning the clocks went forward in New York, lends its
    // place to a film that kept only UTC, 07:30: that is 03:30 EDT.
    const photo = await picture(d, "nyc.jpg", {
      ...time("2024:03:10 07:10:00"),
      "ExifIFD:OffsetTimeOriginal": "+00:00",
      ...newYork,
    });
    const film = video(d, "dst.mov", { "QuickTime:CreateDate": "2024:03:10 07:30:00" });
    const plan = await fix([photo, film]);
    expect(changesOf(plan, "dst.mov")).toMatchObject({
      zone: "-04:00",
      taken: "2024-03-10 03:30:00",
    });
    // The moment is known, so its zone is right the first time: one round sets it, one finds
    // nothing more.
    expect(plan.rounds).toBe(2);
  });

  test("in the hour a fall-back repeats, a place's zone is the one at the film's moment", async () => {
    const d = scratch();
    // 06:30 UTC on 3 November 2024 is 01:30 in New York the second time, under -05:00.
    const photo = await picture(d, "nyc.jpg", {
      ...time("2024:11:03 01:20:00"),
      "ExifIFD:OffsetTimeOriginal": "-05:00",
      ...newYork,
    });
    const film = video(d, "fall.mov", { "QuickTime:CreateDate": "2024:11:03 06:30:00" });
    const plan = await fix([photo, film]);
    expect(changesOf(plan, "fall.mov")).toMatchObject({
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

    const never = new Settle();
    let ran = 0;
    expect(await inRounds(async () => ((ran += 1), true), never)).toBe(MAX_ROUNDS);
    expect(ran).toBe(MAX_ROUNDS);
    expect(never.conflicts.map((c) => c.fact)).toEqual(["rounds"]);
    // Settling on the last round is no conflict.
    const late = new Settle();
    expect(await inRounds(async (n) => n < MAX_ROUNDS, late)).toBe(MAX_ROUNDS);
    expect(late.conflicts).toEqual([]);
    const calm = new Settle();
    expect(await inRounds(async () => false, calm)).toBe(1);
    expect(calm.conflicts).toEqual([]);
  });

  test("a phone's video that kept only UTC takes its camera from its own keys, its start from its name, and its zone from that phone's nearest photo", async () => {
    const d = scratch();
    // At sea, with no place and no track: nothing but the other files says which zone it was.
    const phone = await picture(d, "PXL_20241225_120000000.jpg", {
      "IFD0:Make": "Google",
      "IFD0:Model": "Pixel 8 Pro",
      ...time("2024:12:25 09:00:00"),
      "ExifIFD:OffsetTimeOriginal": "-03:00",
    });
    // Another camera's picture is nearer in time, in another zone: the phone's own leads.
    const camera = await picture(d, "IMG_0001.jpg", {
      ...CAMERA,
      ...time("2024:12:25 11:59:00"),
      "ExifIFD:OffsetTimeOriginal": "-02:00",
    });
    const film = video(d, "PXL_20241225_135910948.mp4", {
      "Keys:AndroidModel": "Pixel 8 Pro",
      "QuickTime:CreateDate": "2024:12:25 13:59:43",
    });
    const { reads } = await readFiles(tool, [phone, camera, film]);
    expect(reads.find((r) => r.info.file === film)?.info).toMatchObject({
      make: "Google",
      model: "Pixel 8 Pro",
      utc: "2024-12-25 13:59:10",
    });
    const plan = await fix([phone, camera, film]);
    expect(changesOf(plan, ".mp4")).toMatchObject({ zone: "-03:00", taken: "2024-12-25 10:59:10" });
    expect(plan.guesses.find((g) => g.file === film)).toMatchObject({
      facts: ["zone"],
      reason: "the time zone of PXL_20241225_120000000.jpg, taken nearest it",
    });
    // With no photo of its own, it follows whichever file was taken nearest.
    const alone = await fix([camera, film]);
    expect(changesOf(alone, ".mp4")).toMatchObject({
      zone: "-02:00",
      taken: "2024-12-25 11:59:10",
    });
    // With nothing zoned beside it, it keeps only its UTC time.
    expect(changesOf(await fix([film]), ".mp4")).toEqual({});
  });

  test("file numbers and cameras", () => {
    expect(fileNumberOf("/a/IMG_0412.CR3")).toBe(412);
    expect(fileNumberOf("/a/2024-12-24 trip 7.jpg")).toBe(7);
    expect(fileNumberOf("/a/sunset.jpg")).toBeUndefined();
  });
});

describe("reading a picture's dynamic range", { tags: ["sanity"] }, () => {
  test("a JPEG exported with HDR reads as HDR; an SDR one has none", async () => {
    const d = scratch();
    const hdr = await hdrPhoto(d, "h.jpg", {});
    const sdr = await picture(d, "s.jpg");
    const { reads } = await readFiles(tool, [hdr, sdr]);
    expect(reads.map((r) => [r.info.file, r.info.range])).toEqual([
      [hdr, "hdr"],
      [sdr, undefined],
    ]);
  });
});
