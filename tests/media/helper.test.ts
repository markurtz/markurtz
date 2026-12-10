// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// web:setup --media (media plan N-023 to N-026): checks N-090, N-094, N-095 and N-096. Fixture
// photos are made here with sharp and exiftool; the bucket is a map in memory.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  DEFAULT_LICENCE,
  gaps,
  makePoster,
  readPhotos,
  repair,
  run,
  sequenceOf,
  sidecarOf,
  trackPositions,
  widthsFor,
  writeEntries,
  zoneAt,
  zoneOffset,
  type Photo,
} from "../../.config/mise/tasks/web/lib/media";
import type { Storage } from "../../.config/mise/tasks/web/lib/storage";
import { mediaSchema } from "../../src/lib/content/schema";

const exif = (args: string[]): string => execFileSync("exiftool", args, { encoding: "utf8" });

/** A bucket in memory. */
const memory = (): Storage & { objects: Map<string, Uint8Array> } => {
  const objects = new Map<string, Uint8Array>();
  return {
    name: "memory",
    objects,
    put: async (key, body) => {
      objects.set(key, body);
    },
    has: async (key) => objects.has(key),
    list: async (prefix = "") => [...objects.keys()].filter((k) => k.startsWith(prefix)).toSorted(),
    url: (key) => `https://media.test/${key}`,
  };
};

/** Tags for a fixture: a full set, less any left out. */
interface Fixture {
  readonly time?: string;
  readonly offset?: string;
  readonly lat?: number;
  readonly lon?: number;
  readonly lens?: boolean;
}

/** Writes a JPEG with EXIF to a folder. */
const photo = async (dir: string, name: string, f: Fixture, width = 2600): Promise<string> => {
  const file = join(dir, name);
  await sharp({
    create: { width, height: Math.round(width / 1.5), channels: 3, background: "#2c7a78" },
  })
    .jpeg()
    .toFile(file);
  const args = ["-q", "-overwrite_original", "-Make=Sony", "-Model=ILCE-7M4"];
  if (f.lens !== false) args.push("-LensModel=FE 24-70mm F2.8 GM II");
  if (f.time) args.push(`-DateTimeOriginal=${f.time}`);
  if (f.offset) args.push(`-OffsetTimeOriginal=${f.offset}`);
  if (f.lat !== undefined && f.lon !== undefined)
    args.push(
      `-GPSLatitude=${f.lat}`,
      `-GPSLatitudeRef=${f.lat < 0 ? "S" : "N"}`,
      `-GPSLongitude=${f.lon}`,
      `-GPSLongitudeRef=${f.lon < 0 ? "W" : "E"}`,
    );
  exif([...args, file]);
  return file;
};

/** A photo record for the pure rules. */
const rec = (file: string, p: Partial<Photo>): Photo => ({
  file,
  seq: sequenceOf(file),
  camera: "Sony ILCE-7M4",
  lens: "FE 24-70mm",
  width: 100,
  height: 100,
  ...p,
});

const noZone = (): undefined => undefined;
const ny = (): string => "America/New_York";

/** Three photos: the middle one has no location; the last is `minutes` past 14:00 at `lat`. */
const far = (minutes: string, lat: number): Photo[] => [
  rec("/a/IMG_1.jpg", {
    time: "2026:01:10 14:00:00",
    offset: "-03:00",
    lat: -64.8,
    lon: -63.5,
  }),
  rec("/a/IMG_2.jpg", { time: "2026:01:10 14:10:00", offset: "-03:00" }),
  rec("/a/IMG_3.jpg", {
    time: `2026:01:10 14:${minutes}:00`,
    offset: "-03:00",
    lat,
    lon: -63.5,
  }),
];

describe("repair rules (N-096)", () => {
  test("a location between two neighbors inside the limits gets their midpoint", () => {
    const photos = [
      rec("/a/IMG_1.jpg", {
        time: "2026:01:10 14:00:00",
        offset: "-03:00",
        lat: -64.8,
        lon: -63.5,
      }),
      rec("/a/IMG_2.jpg", { time: "2026:01:10 14:10:00", offset: "-03:00" }),
      rec("/a/IMG_3.jpg", {
        time: "2026:01:10 14:20:00",
        offset: "-03:00",
        lat: -64.81,
        lon: -63.51,
      }),
    ];
    const done = repair(photos, { zoneAt: noZone });
    expect(photos[1]?.lat).toBeCloseTo(-64.805, 6);
    expect(photos[1]?.lon).toBeCloseTo(-63.505, 6);
    expect(done).toEqual([
      expect.objectContaining({
        file: "/a/IMG_2.jpg",
        field: "location",
        rule: "midpoint of IMG_1.jpg and IMG_3.jpg",
      }),
    ]);
  });

  test("neighbors too far apart in time or in place leave the gap", () => {
    const late = far("45", -64.81);
    expect(repair(late, { zoneAt: noZone })).toEqual([]);
    const away = far("20", -64.9);
    expect(repair(away, { zoneAt: noZone })).toEqual([]);
    // The limits can be widened.
    expect(repair(far("45", -64.81), { zoneAt: noZone, nearMinutes: 60 })).toHaveLength(1);
    expect(repair(far("20", -64.9), { zoneAt: noZone, nearKm: 20 })).toHaveLength(1);
  });

  test("a missing time in a numbered sequence falls between its neighbors", () => {
    const photos = [
      rec("/a/DSC_0010.jpg", { time: "2026:01:10 14:00:00" }),
      rec("/a/DSC_0011.jpg", {}),
      rec("/a/DSC_0014.jpg", { time: "2026:01:10 14:08:00" }),
    ];
    repair(photos, { zoneAt: noZone });
    expect(photos[1]?.time).toBe("2026:01:10 14:02:00");
  });

  test("the offset comes from the place and the date, daylight saving included", () => {
    const winter = [rec("/a/1.jpg", { time: "2026:01:10 12:00:00", lat: 40.7, lon: -74 })];
    const summer = [rec("/a/2.jpg", { time: "2026:07:10 12:00:00", lat: 40.7, lon: -74 })];
    repair(winter, { zoneAt: ny });
    repair(summer, { zoneAt: ny });
    expect(winter[0]?.offset).toBe("-05:00");
    expect(summer[0]?.offset).toBe("-04:00");
    expect(zoneOffset("Asia/Kolkata", "2026:03:01 09:00:00")).toBe("+05:30");
  });

  test("--shift moves every capture time first, so the other rules match the real moment", () => {
    const photos = [
      rec("/a/1.jpg", { time: "2026:01:10 23:30:00", offset: "-03:00", lat: 1, lon: 1 }),
    ];
    repair(photos, { zoneAt: noZone, shift: "+01:00" });
    expect(photos[0]?.time).toBe("2026:01:11 00:30:00");
  });

  test("a photo lists the fields still missing, and --strip-gps lets location go", () => {
    const p = rec("/a/1.jpg", { lens: undefined, time: "2026:01:10 12:00:00" });
    expect(gaps(p)).toEqual(["lens", "offset", "location"]);
    expect(gaps(p, { stripGps: true })).toEqual(["lens", "offset"]);
  });

  test("sizes never go wider than the original", () => {
    expect(widthsFor(3000)).toEqual([480, 960, 1600, 2400]);
    expect(widthsFor(1200)).toEqual([480, 960]);
    expect(widthsFor(300)).toEqual([300]);
  });
});

describe("media.yaml entries (N-090)", () => {
  const yaml = `# The media list.
images:
  - key: antarctica-1
    width: 800
    height: 533
    widths:
      - 800
    placeholder: true
films: []
`;
  const entry = {
    kind: "images" as const,
    key: "antarctica-1",
    width: 2600,
    height: 1733,
    widths: [480, 960, 1600, 2400],
    alt: "A ship in the ice",
    credit: "Mark Kurtz",
    licence: DEFAULT_LICENCE,
  };

  test("a new photo replaces its placeholder, keeps the comments and passes the schema", () => {
    const out = writeEntries(yaml, [entry]);
    expect(out).toContain("# The media list.");
    expect(out).not.toContain("placeholder");
    const parsed = mediaSchema.parse(parse(out));
    expect(parsed.images[0]).toEqual({ ...entry, kind: undefined, licence: "CC BY-NC 4.0" });
  });

  test("a real entry with the same key stops the run: the helper only adds", () => {
    expect(() => writeEntries(writeEntries(yaml, [entry]), [entry])).toThrow(/already in/);
  });

  test("a film entry has no widths and passes the schema", () => {
    const out = writeEntries(yaml, [
      {
        kind: "films",
        key: "antarctica-film",
        width: 2600,
        height: 1733,
        alt: "Ice",
        credit: "Mark Kurtz",
        licence: DEFAULT_LICENCE,
      },
    ]);
    expect(mediaSchema.parse(parse(out)).films).toEqual([
      expect.objectContaining({ key: "antarctica-film", width: 2600, height: 1733 }),
    ]);
  });
});

describe("with exiftool", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "media-fixtures-"));
  });

  test("a GPX track geotags a photo by its capture time (N-096)", async () => {
    const file = await photo(
      dir,
      "track_1.jpg",
      { time: "2026:01:10 14:05:00", offset: "-03:00" },
      64,
    );
    const gpx = join(dir, "walk.gpx");
    writeFileSync(
      gpx,
      `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
<trkpt lat="-64.800000" lon="-63.500000"><time>2026-01-10T17:00:00Z</time></trkpt>
<trkpt lat="-64.820000" lon="-63.520000"><time>2026-01-10T17:10:00Z</time></trkpt>
</trkseg></trk></gpx>`,
    );
    const [p] = readPhotos([file]);
    const found = trackPositions(gpx)([p as Photo]);
    const at = found.get(file);
    expect(at?.[0]).toBeCloseTo(-64.81, 3);
    expect(at?.[1]).toBeCloseTo(-63.51, 3);
  });

  test("the time zone lookup finds the zone at a place", async () => {
    const probe = await photo(dir, "probe.jpg", {}, 32);
    expect(zoneAt(probe)(40.71, -74)).toBe("America/New_York");
  });

  test("a film's poster comes from the still beside it", async () => {
    const film = join(dir, "clip.mp4");
    writeFileSync(film, "not read");
    await sharp({ create: { width: 1920, height: 1080, channels: 3, background: "#123" } })
      .jpeg()
      .toFile(join(dir, "clip.jpg"));
    const out = join(dir, "clip-poster.jpg");
    await makePoster(film, 1280, out);
    expect((await sharp(out).metadata()).width).toBe(1280);
  });

  describe("a run on a folder (N-090, N-094, N-095)", () => {
    let folder: string;
    let media: string;
    let alts: string;
    beforeAll(async () => {
      folder = mkdtempSync(join(tmpdir(), "antarctica-"));
      await photo(folder, "DSC_0001.jpg", {
        time: "2026:01:10 14:00:00",
        offset: "-03:00",
        lat: -64.8,
        lon: -63.5,
      });
      await photo(folder, "DSC_0002.jpg", { time: "2026:01:10 14:10:00", offset: "-03:00" });
      await photo(folder, "DSC_0003.jpg", {
        time: "2026:01:10 14:20:00",
        offset: "-03:00",
        lat: -64.81,
        lon: -63.51,
      });
      media = join(mkdtempSync(join(tmpdir(), "content-")), "media.yaml");
      copyFileSync("content/media.yaml", media);
      alts = join(folder, "..", `${Date.now()}-alts.yaml`);
      writeFileSync(alts, "DSC_0001.jpg: Ice\nDSC_0002.jpg: A ship\nDSC_0003.jpg: Penguins\n");
    });

    test("checks, repairs to a sidecar, sizes, uploads and records every photo", async () => {
      const original = readFileSync(join(folder, "DSC_0002.jpg"));
      const bucket = memory();
      const lines: string[] = [];
      const result = await run({
        folder,
        key: "antarctica",
        yes: true,
        altFile: alts,
        mediaYaml: media,
        storage: bucket,
        log: (l) => lines.push(l),
        zoneAt: () => "America/Punta_Arenas",
      });
      // The one repair is listed and written beside the original, which is untouched.
      expect(result.repairs).toEqual([
        expect.objectContaining({ field: "location", file: join(folder, "DSC_0002.jpg") }),
      ]);
      expect(lines.some((l) => l.startsWith("repair  DSC_0002.jpg  location"))).toBe(true);
      expect(readFileSync(join(folder, "DSC_0002.jpg"))).toEqual(original);
      expect(
        exif(["-s3", "-n", "-GPSLatitude", sidecarOf(join(folder, "DSC_0002.jpg"))]).trim(),
      ).toBe("-64.805");
      // Four sizes each, and three schema-valid entries in place of the placeholders.
      expect([...bucket.objects.keys()].toSorted()).toEqual(
        ["1", "2", "3"]
          .flatMap((n) => [480, 960, 1600, 2400].map((w) => `antarctica-${n}-${w}.webp`))
          .toSorted(),
      );
      const images = mediaSchema.parse(parse(readFileSync(media, "utf8"))).images;
      const one = images.find((i) => i.key === "antarctica-2");
      expect(one).toEqual(
        expect.objectContaining({
          width: 2600,
          widths: [480, 960, 1600, 2400],
          alt: "A ship",
          licence: "CC BY-NC 4.0",
        }),
      );
      expect(one?.placeholder).toBeUndefined();

      // Every size keeps the camera, lens, time with offset and place (N-094), repairs included.
      const out = mkdtempSync(join(tmpdir(), "sizes-"));
      for (const w of [480, 2400]) {
        const file = join(out, `2-${w}.webp`);
        writeFileSync(file, bucket.objects.get(`antarctica-2-${w}.webp`) as Uint8Array);
        const [tags] = JSON.parse(
          exif([
            "-j",
            "-n",
            "-Make",
            "-Model",
            "-LensModel",
            "-DateTimeOriginal",
            "-OffsetTimeOriginal",
            "-GPSLatitude",
            "-GPSLongitude",
            file,
          ]),
        ) as Record<string, unknown>[];
        expect(tags).toEqual(
          expect.objectContaining({
            Make: "Sony",
            Model: "ILCE-7M4",
            LensModel: "FE 24-70mm F2.8 GM II",
            DateTimeOriginal: "2026:01:10 14:10:00",
            OffsetTimeOriginal: "-03:00",
            GPSLatitude: -64.805,
            GPSLongitude: -63.505,
          }),
        );
      }
    });

    test("a key already in the bucket stops the run", async () => {
      const bucket = memory();
      await bucket.put("antarctica-1-480.webp", new Uint8Array([1]), "image/webp");
      const fresh = join(mkdtempSync(join(tmpdir(), "content-")), "media.yaml");
      copyFileSync("content/media.yaml", fresh);
      await expect(
        run({
          folder,
          key: "antarctica",
          yes: true,
          altFile: alts,
          mediaYaml: fresh,
          storage: bucket,
          log: () => undefined,
          zoneAt: noZone,
        }),
      ).rejects.toThrow(/already in memory/);
    });
  });

  test("a photo with a gap stops the run unless --allow-missing (N-095)", async () => {
    const folder = mkdtempSync(join(tmpdir(), "gaps-"));
    await photo(
      folder,
      "IMG_1.jpg",
      { time: "2026:01:10 14:00:00", offset: "-03:00", lat: 1, lon: 1, lens: false },
      600,
    );
    const alts = join(folder, "..", `${Date.now()}-gap-alts.yaml`);
    writeFileSync(alts, "IMG_1.jpg: A photo\n");
    const media = join(mkdtempSync(join(tmpdir(), "content-")), "media.yaml");
    copyFileSync("content/media.yaml", media);
    const base = {
      folder,
      key: "gaps",
      yes: true,
      altFile: alts,
      mediaYaml: media,
      log: () => undefined,
      zoneAt: noZone,
    };
    const bucket = memory();
    await expect(run({ ...base, storage: bucket })).rejects.toThrow(/still have gaps/);
    expect(bucket.objects.size).toBe(0);
    const let_through = await run({ ...base, storage: bucket, allowMissing: true });
    expect(let_through.gaps.get(join(folder, "IMG_1.jpg"))).toEqual(["lens"]);
    expect([...bucket.objects.keys()]).toEqual(["gaps-1-480.webp"]);
  });

  test("--strip-gps leaves the location out of every size", async () => {
    const folder = mkdtempSync(join(tmpdir(), "private-"));
    await photo(
      folder,
      "IMG_1.jpg",
      { time: "2026:01:10 14:00:00", offset: "-03:00", lat: 40.7, lon: -74 },
      600,
    );
    const alts = join(folder, "..", `${Date.now()}-private-alts.yaml`);
    writeFileSync(alts, "IMG_1.jpg: Home\n");
    const media = join(mkdtempSync(join(tmpdir(), "content-")), "media.yaml");
    copyFileSync("content/media.yaml", media);
    const bucket = memory();
    await run({
      folder,
      key: "private",
      yes: true,
      altFile: alts,
      mediaYaml: media,
      storage: bucket,
      log: () => undefined,
      zoneAt: noZone,
      stripGps: true,
    });
    const file = join(folder, "out.webp");
    writeFileSync(file, bucket.objects.get("private-1-480.webp") as Uint8Array);
    expect(exif(["-s3", "-GPSLatitude", "-Make", file]).trim()).toBe("Sony");
  });
});
