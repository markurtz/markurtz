// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// media:studio, from checking a folder to the uploads and media.yaml. Fixture photos
// are made here with sharp and exiftool; the bucket is a map in memory, and media.yaml and the
// album are copies in a temporary folder.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, test } from "vitest";
import { parse, parseDocument, type YAMLMap, type YAMLSeq } from "yaml";
import * as fc from "fast-check";
import {
  clean,
  cli,
  DEFAULT_LICENSE,
  makePreview,
  previews,
  PREVIEW_WIDTH,
  describe as describeStep,
  distanceKm,
  filesOf,
  folderFiles,
  formatOffset,
  gaps,
  offsetMinutes,
  parseArgs,
  readKeywords,
  readTagLists,
  takenOf,
  wallMs,
  type Entry,
  type Step,
  makePoster,
  midpoint,
  entryFor,
  readPhotos,
  repair,
  plan,
  TAG_GROUPS,
  tagsFrom,
  putEntry,
  dropEntry,
  run,
  sequenceOf,
  sidecarOf,
  trackPositions,
  widthsFor,
  writeSidecar,
  zoneAt,
  zoneOffset,
  type Photo,
} from "../../src/studio";
import type { Storage } from "../../src/storage";
import {
  mediaSchema,
  TAG_GROUPS as SITE_TAG_GROUPS,
} from "../../../../apps/web/src/lib/content/schema";
import { PREVIEW_MAX_BYTES } from "@markurtz/media-contract/files";
import { captureConsole } from "../../../../tests/helpers/console";
import { withEnv } from "../../../../tests/helpers/env";
import { tempDir } from "../../../../tests/helpers/fs";
import { exif, photo } from "../helpers/photos";

/** A bucket in memory. */
const memory = (): Storage & { objects: Map<string, Uint8Array> } => {
  const objects = new Map<string, Uint8Array>();
  return {
    name: "memory",
    objects,
    put: async (key, body) => {
      objects.set(key, "path" in body ? readFileSync(body.path) : body);
    },
    has: async (key) => objects.has(key),
    read: async (key) => {
      const bytes = objects.get(key);
      return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
    },
    delete: async (key) => {
      objects.delete(key);
    },
    list: async (prefix = "") => [...objects.keys()].filter((k) => k.startsWith(prefix)).toSorted(),
    url: (key) => `https://media.test/${key}`,
  };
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

describe("repair rules", { tags: ["sanity"] }, () => {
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

describe("media.yaml entries", { tags: ["sanity"] }, () => {
  const yaml = `# The media list.
images:
  - key: studio/antarctica/01
    width: 800
    height: 533
    widths:
      - 800
    placeholder: true
films: []
`;
  const entry = {
    kind: "images" as const,
    key: "studio/antarctica/01",
    width: 2600,
    height: 1733,
    widths: [480, 960, 1600, 2400],
    version: "3fa9c2e1",
    source: { name: "IMG_1.jpg", sha256: "3fa9c2e1".padEnd(64, "0") },
    alt: "A ship in the ice",
    credit: "Mark Kurtz",
    license: DEFAULT_LICENSE,
    preview: "data:image/webp;base64,UklGRg==",
  };

  test("a new photo takes its placeholder's place, keeps the comments and passes the schema", () => {
    const doc = parseDocument(yaml);
    putEntry(doc, entry);
    const out = doc.toString();
    expect(out).toContain("# The media list.");
    expect(out).not.toContain("placeholder");
    const { kind: _kind, ...fields } = entry;
    expect(mediaSchema.parse(parse(out)).images).toEqual([fields]);
  });

  test("a replacement keeps the words, and an entry can be dropped", () => {
    const doc = parseDocument(yaml);
    putEntry(doc, { ...entry, caption: "Kept" } as typeof entry);
    putEntry(doc, {
      kind: "images",
      key: entry.key,
      width: 10,
      height: 10,
      widths: [10],
      version: "00000000",
    });
    expect(parse(doc.toString()).images[0]).toEqual(
      expect.objectContaining({ alt: "A ship in the ice", caption: "Kept", version: "00000000" }),
    );
    dropEntry(doc, "images", entry.key);
    expect(parse(doc.toString()).images).toEqual([]);
  });

  test("a film entry has no widths and passes the schema", () => {
    const doc = parseDocument(yaml);
    putEntry(doc, {
      ...entry,
      kind: "films",
      key: "studio/antarctica/film",
      widths: undefined,
      preview: undefined,
    });
    expect(mediaSchema.parse(parse(doc.toString())).films).toEqual([
      expect.objectContaining({ key: "studio/antarctica/film", version: "3fa9c2e1" }),
    ]);
  });
});

/** A fake sha256 made of one character. */
const sha = (c: string): string => c.repeat(64);

describe("tags from Lightroom keywords", { tags: ["sanity"] }, () => {
  const lists = { subject: ["penguin", "glacier"], people: ["Mark Kurtz"], theme: ["wildlife"] };

  test("the helper and the site agree on the groups", () => {
    expect(TAG_GROUPS).toEqual(SITE_TAG_GROUPS);
  });

  test("the parent keyword names the group, and only people keep their capitals", () => {
    expect(
      tagsFrom(["Subject|Penguin", "People|Mark Kurtz", "Theme|Wildlife", "Subject"], lists),
    ).toEqual({
      tags: { subject: ["penguin"], people: ["Mark Kurtz"], theme: ["wildlife"] },
      problems: [],
    });
    expect(tagsFrom([], lists)).toEqual({ tags: undefined, problems: [] });
  });

  test("a keyword with no group, another parent or not in its list is named", () => {
    expect(tagsFrom(["Penguin", "Places|Antarctica", "Subject|Seal"], lists).problems).toEqual([
      '"Penguin" has no group: file it under Subject, People or Theme in Lightroom',
      '"Places|Antarctica" is under "Places", not Subject, People or Theme',
      'subject tag "seal" is not in apps/web/src/content/labels.yaml: add it, or fix the keyword',
    ]);
  });
});

describe("the sync plan", { tags: ["sanity"] }, () => {
  const doc = (): ReturnType<typeof parseDocument> =>
    parseDocument(`images:
  - { key: studio/a/01, width: 1, height: 1, widths: [480], placeholder: true }
  - { key: studio/a/02, width: 1, height: 1, widths: [480], version: aaaaaaaa, source: { name: A.jpg, sha256: ${sha("a")} }, alt: A, license: L }
  - { key: studio/a/03, width: 1, height: 1, widths: [480], version: bbbbbbbb, source: { name: B.jpg, sha256: ${sha("b")} }, alt: B, license: L }
  - { key: studio/a/04, width: 1, height: 1, widths: [480], placeholder: true }
  - { key: studio/other/09, width: 1, height: 1, widths: [480], placeholder: true }
films: []
`);
  const hashes: Record<string, string> = {
    "A.jpg": sha("a"),
    "B.jpg": sha("c"),
    "C.jpg": sha("d"),
    "D.jpg": sha("e"),
    "E.jpg": sha("f"),
  };
  const hashOf = (f: string): string => hashes[f.replace(/^.*\//, "")] as string;
  const bucket = new Set([
    "studio/a/02/480-aaaaaaaa.webp",
    "studio/a/03/480-bbbbbbbb.webp",
    "studio/a/07/480-00000000.webp",
  ]);

  test("same hash skips, a new hash replaces, new names fill placeholders and then new numbers", () => {
    const steps = plan(
      "a",
      { films: [], photos: ["/f/A.jpg", "/f/B.jpg", "/f/C.jpg", "/f/D.jpg", "/f/E.jpg"] },
      doc(),
      ["studio/a/04", "studio/a/02", "studio/a/03", "studio/a/01"],
      bucket,
      hashOf,
    );
    expect(steps.map((s) => [s.do, "key" in s ? s.key : s.entry.key])).toEqual([
      ["skip", "studio/a/02"],
      ["replace", "studio/a/03"],
      // Placeholders in the album's order first, then past every number used, the bucket's too.
      ["add", "studio/a/04"],
      ["add", "studio/a/01"],
      ["add", "studio/a/08"],
    ]);
  });

  test("a size missing from the bucket is listed for upload, and a file gone from the folder is listed", () => {
    const steps = plan("a", { films: [], photos: ["/f/A.jpg"] }, doc(), [], new Set(), hashOf);
    expect(steps).toEqual([
      expect.objectContaining({ do: "missing", absent: ["studio/a/02/480-aaaaaaaa.webp"] }),
      expect.objectContaining({
        do: "gone",
        entry: expect.objectContaining({ key: "studio/a/03" }),
      }),
    ]);
  });
});

/** A copy of media.yaml and one album, so a run changes nothing in the repo. */
const sandbox = (
  album: string,
): {
  media: string;
  retired: string;
  studioDir: string;
  albumFile: string;
  labelsYaml: string;
} => {
  const root = mkdtempSync(join(tmpdir(), "content-"));
  const studioDir = join(root, "studio");
  mkdirSync(studioDir);
  const media = join(root, "media.yaml");
  // The album as it was before any upload: every one of its entries a placeholder.
  const doc = parseDocument(readFileSync("apps/web/src/content/media.yaml", "utf8"));
  const images = doc.get("images") as YAMLSeq<YAMLMap>;
  for (const it of images.items.filter((i) =>
    String(i.get("key")).startsWith(`studio/${album}/`),
  )) {
    for (const k of ["version", "source", "alt", "credit", "license", "tags", "preview"])
      it.delete(k);
    it.set("placeholder", true);
  }
  writeFileSync(media, doc.toString({ lineWidth: 0 }));
  const labelsYaml = join(root, "labels.yaml");
  writeFileSync(
    labelsYaml,
    "media:\n  subject: [penguin, glacier]\n  people: [Mark Kurtz]\n  theme: [wildlife]\n",
  );
  const albumFile = join(studioDir, `${album}.yaml`);
  try {
    copyFileSync(`apps/web/src/content/studio/${album}.yaml`, albumFile);
  } catch {
    writeFileSync(albumFile, "photos: []\n");
  }
  return { media, retired: join(root, "media-retired.yaml"), studioDir, albumFile, labelsYaml };
};
const entries = (media: string): ReturnType<typeof mediaSchema.parse>["images"] =>
  mediaSchema.parse(parse(readFileSync(media, "utf8"))).images;

/**
 * A folder named for the album with three photos, a bucket and a copy of the content, after a
 * first sync: each test makes its own, so any one runs alone or again.
 */
const synced = async (): Promise<{
  folder: string;
  box: ReturnType<typeof sandbox>;
  bucket: ReturnType<typeof memory>;
  lines: string[];
  first: Awaited<ReturnType<typeof run>>;
  sync: (more?: Partial<Parameters<typeof run>[0]>) => ReturnType<typeof run>;
}> => {
  // The folder is named for the album, so no --album is needed.
  const folder = join(mkdtempSync(join(tmpdir(), "pictures-")), "antarctica");
  mkdirSync(folder);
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
  const alts = join(folder, "..", "alts.yaml");
  writeFileSync(alts, "DSC_0001.jpg: Ice\nDSC_0002.jpg: A ship\nDSC_0003.jpg: Penguins\n");
  const box = sandbox("antarctica");
  const bucket = memory();
  const lines: string[] = [];
  const sync = (more: Partial<Parameters<typeof run>[0]> = {}): ReturnType<typeof run> =>
    run({
      folder,
      yes: true,
      altFile: alts,
      mediaYaml: box.media,
      studioDir: box.studioDir,
      labelsYaml: box.labelsYaml,
      storage: bucket,
      log: (l) => lines.push(l),
      zoneAt: () => "America/Punta_Arenas",
      now: () => new Date("2026-12-01T12:00:00Z"),
      ...more,
    });
  const first = await sync();
  return { folder, box, bucket, lines, first, sync };
};

/** Tests that run exiftool, sharp or ffmpeg for real, which take seconds on a busy machine. */
const TOOL_TIMEOUT = 30_000;

describe("with exiftool", { tags: ["sanity"], timeout: TOOL_TIMEOUT }, () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "media-fixtures-"));
  });

  test("a GPX track geotags a photo by its capture time", async () => {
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

  describe("syncing a folder with its album", () => {
    test("a first run checks, repairs to a sidecar, sizes, uploads and records every photo", async () => {
      const { folder, box, bucket, lines, first: result } = await synced();
      const original = readFileSync(join(folder, "DSC_0002.jpg"));
      // The one repair is listed and written beside the original, which is untouched.
      expect(result.repairs).toEqual([
        expect.objectContaining({ field: "location", file: join(folder, "DSC_0002.jpg") }),
      ]);
      expect(lines.some((l) => /^repair +DSC_0002\.jpg +location/.test(l))).toBe(true);
      expect(readFileSync(join(folder, "DSC_0002.jpg"))).toEqual(original);
      expect(
        exif(["-s3", "-n", "-GPSLatitude", sidecarOf(join(folder, "DSC_0002.jpg"))]).trim(),
      ).toBe("-64.805");
      const images = entries(box.media);
      const one = images.find((i) => i.source?.name === "DSC_0002.jpg");
      expect(one).toEqual(
        expect.objectContaining({
          width: 2600,
          widths: [480, 960, 1600, 2400],
          version: one?.source?.sha256.slice(0, 8),
          alt: "A ship",
          license: "CC BY-NC 4.0",
        }),
      );
      expect(one?.placeholder).toBeUndefined();
      // Each photo gets its blurred preview.
      expect(images.filter((i) => i.version).every((i) => i.preview)).toBe(true);
      expect([...bucket.objects.keys()].toSorted()).toEqual(
        images
          .filter((i) => i.version)
          .flatMap((i) => [480, 960, 1600, 2400].map((w) => `${i.key}/${w}-${i.version}.webp`))
          .toSorted(),
      );
      expect(bucket.objects.size).toBe(12);
      // Every uploaded photo is in the album's list, once, in the order uploaded.
      const listed = (parse(readFileSync(box.albumFile, "utf8")) as { photos: string[] }).photos;
      const keys = images.filter((i) => i.source).map((i) => i.key);
      expect(listed.filter((k) => keys.includes(k)).toSorted()).toEqual(keys.toSorted());
      expect(new Set(listed).size).toBe(listed.length);

      // Every size keeps the camera, lens, time with offset and place, repairs included.
      const out = mkdtempSync(join(tmpdir(), "sizes-"));
      for (const w of [480, 2400]) {
        const file = join(out, `${w}.webp`);
        writeFileSync(
          file,
          bucket.objects.get(`${one?.key}/${w}-${one?.version}.webp`) as Uint8Array,
        );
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

    test("a second run uploads nothing", async () => {
      const { lines, sync } = await synced();
      const result = await sync();
      expect(result.uploaded).toEqual([]);
      expect(result.steps.every((s) => s.do === "skip")).toBe(true);
      expect(lines.at(-1)).toMatch(/Nothing to do/);
    });

    test("a photo recorded before previews gets one, uploading nothing", async () => {
      const { box, lines, sync } = await synced();
      const key = entries(box.media).find((i) => i.source?.name === "DSC_0002.jpg")?.key;
      const doc = parseDocument(readFileSync(box.media, "utf8"));
      const it = (doc.get("images") as YAMLSeq<YAMLMap>).items.find(
        (i) => i.get("key") === key,
      ) as YAMLMap;
      const had = it.get("preview");
      it.delete("preview");
      writeFileSync(box.media, doc.toString({ lineWidth: 0 }));
      const result = await sync();
      expect(result.uploaded).toEqual([]);
      expect(lines.some((l) => l.startsWith("preview  DSC_0002.jpg"))).toBe(true);
      expect(entries(box.media).find((i) => i.key === key)?.preview).toBe(had);
    });

    test("a re-exported photo is replaced under a new version, and its old files wait to be cleaned", async () => {
      const { folder, box, bucket, sync } = await synced();
      const before = entries(box.media).find((i) => i.source?.name === "DSC_0003.jpg");
      await photo(
        folder,
        "DSC_0003.jpg",
        { time: "2026:01:10 14:20:00", offset: "-03:00", lat: -64.81, lon: -63.51 },
        2000,
      );
      const result = await sync();
      expect(result.steps.map((s) => s.do)).toEqual(["skip", "skip", "replace"]);
      const after = entries(box.media).find((i) => i.source?.name === "DSC_0003.jpg");
      expect(after?.key).toBe(before?.key);
      expect(after?.version).not.toBe(before?.version);
      expect(after).toEqual(expect.objectContaining({ width: 2000, alt: "Penguins" }));
      // The old version stays on the host, since a live release may still show it, and is listed.
      const old = filesOf({ ...(before as unknown as Entry), kind: "images" });
      expect(old.every((f) => bucket.objects.has(f))).toBe(true);
      expect(result.retired).toEqual(old);
      expect(parse(readFileSync(box.retired, "utf8"))).toEqual({
        files: old.map((file) => ({ file, since: "2026-12-01" })),
      });
      // 2000 px wide now, so three new sizes: nothing is made wider than the original.
      expect(bucket.objects.size).toBe(15);

      // --clean deletes them only once they have waited 30 days.
      const cleanAt = (day: string): Promise<string[]> =>
        clean({
          mediaYaml: box.media,
          storage: bucket,
          yes: true,
          log: () => undefined,
          now: () => new Date(day),
        });
      expect(await cleanAt("2026-12-30T23:00:00Z")).toEqual([]);
      expect(await cleanAt("2026-12-31T00:00:00Z")).toEqual(old);
      expect(old.some((f) => bucket.objects.has(f))).toBe(false);
      expect(parse(readFileSync(box.retired, "utf8"))).toEqual({ files: [] });
    });

    test("a size missing from the bucket is uploaded again", async () => {
      const { box, bucket, sync } = await synced();
      const one = entries(box.media).find((i) => i.source?.name === "DSC_0001.jpg");
      const lost = `${one?.key}/960-${one?.version}.webp`;
      bucket.objects.delete(lost);
      const result = await sync();
      expect(result.uploaded).toEqual([lost]);
    });

    test("a photo gone from the folder is listed and left, and --prune retires it", async () => {
      const { folder, box, bucket, lines, sync } = await synced();
      rmSync(join(folder, "DSC_0001.jpg"));
      const gone = entries(box.media).find((i) => i.source?.name === "DSC_0001.jpg");
      const kept = await sync();
      expect(kept.retired).toEqual([]);
      expect(lines.some((l) => l.startsWith("gone") && l.includes("--prune"))).toBe(true);
      const pruned = await sync({ prune: true });
      expect(pruned.retired).toHaveLength(4);
      expect(pruned.retired.every((f) => bucket.objects.has(f))).toBe(true);
      expect(entries(box.media).some((i) => i.key === gone?.key)).toBe(false);
      expect(readFileSync(box.albumFile, "utf8")).not.toContain(`- ${gone?.key}\n`);
      // Its number is retired, so the next new photo skips it.
      expect(parse(readFileSync(box.albumFile, "utf8")).retired).toEqual([
        Number(gone?.key.slice(-2)),
      ]);
      // A later run says when retired files are due for --clean.
      await sync({ now: () => new Date("2027-01-15T00:00:00Z") });
      expect(lines).toContain(
        "note     4 retired file(s) are past 30 days: mise run media:studio --clean deletes them",
      );
    });

    test("a retired number is never given out again", () => {
      const steps = plan(
        "antarctica",
        { films: [], photos: ["/f/NEW.jpg"] },
        parseDocument("images: []\nfilms: []\n"),
        [],
        new Set(),
        () => sha("9"),
        [99],
      );
      expect(steps.find((s) => s.do === "add")).toEqual(
        expect.objectContaining({ key: "studio/antarctica/100" }),
      );
    });
  });

  test("keywords become tags, an unknown one stops the run, and --tags-only uploads nothing", async () => {
    const folder = mkdtempSync(join(tmpdir(), "keywords-"));
    const file = await photo(
      folder,
      "IMG_1.jpg",
      {
        time: "2026:01:10 14:00:00",
        offset: "-03:00",
        lat: -64.8,
        lon: -63.5,
        keywords: [
          "Subject|Penguin",
          "People|Mark Kurtz",
          "Theme|Wildlife",
          "Subject|Leopard Seal",
        ],
      },
      600,
    );
    const alts = join(folder, "..", `${Date.now()}-kw-alts.yaml`);
    writeFileSync(alts, "IMG_1.jpg: A penguin\n");
    const box = sandbox("kw");
    const bucket = memory();
    const lines: string[] = [];
    const base = {
      folder,
      album: "kw",
      yes: true,
      altFile: alts,
      mediaYaml: box.media,
      studioDir: box.studioDir,
      labelsYaml: box.labelsYaml,
      storage: bucket,
      log: (l: string) => lines.push(l),
      zoneAt: noZone,
    };
    // "leopard seal" is not in the list: the run stops before anything is uploaded, and names it.
    await expect(run(base)).rejects.toThrow(/can't be filed as tags/);
    expect(lines.some((l) => l.includes('subject tag "leopard seal" is not in'))).toBe(true);
    expect(bucket.objects.size).toBe(0);

    // With the keyword fixed, each tag lands in its group.
    exif(["-q", "-overwrite_original", "-XMP-lr:HierarchicalSubject-=Subject|Leopard Seal", file]);
    await run(base);
    const tagged = entries(box.media).find((i) => i.key === "studio/kw/01");
    expect(tagged?.tags).toEqual({
      subject: ["penguin"],
      people: ["Mark Kurtz"],
      theme: ["wildlife"],
    });
    const uploaded = bucket.objects.size;

    // A keyword edit with --tags-only updates media.yaml and uploads and deletes nothing.
    exif(["-q", "-overwrite_original", "-XMP-lr:HierarchicalSubject+=Subject|Glacier", file]);
    const retagged = await run({ ...base, tagsOnly: true });
    expect(retagged.uploaded).toEqual([]);
    expect(retagged.retired).toEqual([]);
    expect(bucket.objects.size).toBe(uploaded);
    const after = entries(box.media).find((i) => i.key === "studio/kw/01");
    expect(after?.tags?.subject).toEqual(["penguin", "glacier"]);
    expect(after?.version).toBe(tagged?.version);
  });

  test("a folder that isn't an album's slug needs --album", async () => {
    const folder = mkdtempSync(join(tmpdir(), "not-an-album-"));
    await photo(folder, "IMG_1.jpg", {}, 64);
    const box = sandbox("antarctica");
    await expect(
      run({
        folder,
        yes: true,
        mediaYaml: box.media,
        studioDir: box.studioDir,
        labelsYaml: box.labelsYaml,
        storage: memory(),
        log: () => undefined,
      }),
    ).rejects.toThrow(/--album/);
  });

  test("a photo with a gap stops the run unless --allow-missing", async () => {
    const folder = mkdtempSync(join(tmpdir(), "gaps-"));
    await photo(
      folder,
      "IMG_1.jpg",
      { time: "2026:01:10 14:00:00", offset: "-03:00", lat: 1, lon: 1, lens: false },
      600,
    );
    const alts = join(folder, "..", `${Date.now()}-gap-alts.yaml`);
    writeFileSync(alts, "IMG_1.jpg: A photo\n");
    const box = sandbox("gaps");
    const base = {
      folder,
      album: "gaps",
      yes: true,
      altFile: alts,
      mediaYaml: box.media,
      studioDir: box.studioDir,
      labelsYaml: box.labelsYaml,
      log: () => undefined,
      zoneAt: noZone,
    };
    const bucket = memory();
    await expect(run({ ...base, storage: bucket })).rejects.toThrow(/still have gaps/);
    expect(bucket.objects.size).toBe(0);
    const letThrough = await run({ ...base, storage: bucket, allowMissing: true });
    expect(letThrough.gaps.get(join(folder, "IMG_1.jpg"))).toEqual(["lens"]);
    const entry = entries(box.media).find((i) => i.key.startsWith("studio/gaps/"));
    expect([...bucket.objects.keys()]).toEqual([`studio/gaps/01/480-${entry?.version}.webp`]);
    // An album with no placeholders gets the next number, appended to its photos.
    expect(parse(readFileSync(box.albumFile, "utf8"))).toEqual({ photos: ["studio/gaps/01"] });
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
    const box = sandbox("private");
    const bucket = memory();
    await run({
      folder,
      album: "private",
      yes: true,
      altFile: alts,
      mediaYaml: box.media,
      studioDir: box.studioDir,
      labelsYaml: box.labelsYaml,
      storage: bucket,
      log: () => undefined,
      zoneAt: noZone,
      stripGps: true,
    });
    const file = join(folder, "out.webp");
    writeFileSync(file, [...bucket.objects.values()][0] as Uint8Array);
    expect(exif(["-s3", "-GPSLatitude", "-Make", file]).trim()).toBe("Sony");
  });
});

describe("time and place", { tags: ["sanity"] }, () => {
  test("a bad time or offset stops, naming it", () => {
    expect(() => wallMs("yesterday")).toThrow("not an EXIF time: yesterday");
    expect(() => offsetMinutes("+5")).toThrow("not an offset (±HH:MM): +5");
  });

  test("an offset and its minutes round-trip, from -12:00 to +14:00 (fast-check)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -720, max: 840 }), (minutes) => {
        expect(offsetMinutes(formatOffset(minutes))).toBe(minutes);
      }),
    );
    expect(formatOffset(0)).toBe("+00:00");
    expect(offsetMinutes("-0330")).toBe(-210);
  });

  test("distance is zero to the same point and the same both ways (fast-check)", () => {
    const point = fc.tuple(
      fc.double({ min: -90, max: 90, noNaN: true }),
      fc.double({ min: -180, max: 180, noNaN: true }),
    );
    fc.assert(
      fc.property(point, point, (a, b) => {
        expect(distanceKm(a, a)).toBe(0);
        expect(distanceKm(a, b)).toBeCloseTo(distanceKm(b, a), 6);
      }),
    );
  });

  test("a name with no number has no sequence", () => {
    expect(sequenceOf("/a/cover.jpg")).toBeUndefined();
  });

  test("a capture time becomes ISO local time, with its offset when it has one", () => {
    expect(takenOf({ time: "2024:12:28 09:25:01", offset: "-03:00" })).toBe(
      "2024-12-28T09:25:01-03:00",
    );
    expect(takenOf({ time: "2024:12:28 09:25:01" })).toBe("2024-12-28T09:25:01");
    expect(takenOf({})).toBeUndefined();
    expect(takenOf(undefined)).toBeUndefined();
  });
});

describe("repairs from a GPS track", { tags: ["sanity"] }, () => {
  test("a photo with no place takes the track's, and one with a place keeps it", () => {
    const photos = [
      rec("/a/IMG_1.jpg", { time: "2026:01:10 14:00:00", offset: "-03:00" }),
      rec("/a/IMG_2.jpg", { time: "2026:01:10 14:05:00", offset: "-03:00", lat: 1, lon: 2 }),
      rec("/a/IMG_3.jpg", { time: "2026:01:10 14:10:00", offset: "-03:00" }),
      rec("/a/IMG_4.jpg", { offset: "-03:00" }),
    ];
    const asked: string[] = [];
    const out = repair(photos, {
      zoneAt: noZone,
      track: (ps) => {
        asked.push(...ps.map((p) => p.file));
        return new Map([["/a/IMG_1.jpg", [-64.1234567, -63.7654321]]]);
      },
    });
    // Only photos with a time and no place are looked up.
    expect(asked).toEqual(["/a/IMG_1.jpg", "/a/IMG_3.jpg"]);
    expect(out).toContainEqual({
      file: "/a/IMG_1.jpg",
      field: "location",
      value: "-64.123457, -63.765432",
      rule: "GPS track",
    });
    expect(photos[1]?.lat).toBe(1);
    expect(photos[2]?.lat).toBeUndefined();
  });

  test("a place with no time zone, or a photo with no time, gets no offset", () => {
    const photos = [rec("/a/IMG_1.jpg", { time: "2026:01:10 14:00:00", lat: 1, lon: 1 })];
    expect(repair(photos, { zoneAt: noZone })).toEqual([]);
    expect(photos[0]?.offset).toBeUndefined();
  });
});

describe("files and entries", { tags: ["sanity"] }, () => {
  const base: Entry = { kind: "images", key: "studio/a/01", width: 10, height: 10 };

  test("an entry's files: none unversioned, each width for a photo, video and poster for a film", () => {
    expect(filesOf(base)).toEqual([]);
    expect(filesOf({ ...base, version: "0123abcd" })).toEqual([]);
    expect(filesOf({ ...base, version: "0123abcd", widths: [480, 960] })).toEqual([
      "studio/a/01/480-0123abcd.webp",
      "studio/a/01/960-0123abcd.webp",
    ]);
    expect(filesOf({ ...base, kind: "films", key: "studio/a/film", version: "0123abcd" })).toEqual([
      "studio/a/film/video-0123abcd.mp4",
      "studio/a/film/poster-0123abcd.jpg",
    ]);
  });

  test("a media.yaml with no list for the kind stops, naming it", () => {
    const doc = parseDocument("images: []\n");
    expect(() => putEntry(doc, { ...base, kind: "films" })).toThrow(
      "apps/web/src/content/media.yaml has no films list",
    );
    expect(() =>
      plan("a", { films: [], photos: [] }, parseDocument("films: []\n"), [], new Set()),
    ).toThrow("apps/web/src/content/media.yaml has no images list");
    dropEntry(doc, "films", "x");
    expect(doc.toString()).toBe("images: []\n");
  });

  test("an album already holding a film refuses a second, naming the first", () => {
    const doc = parseDocument(
      "images: []\nfilms:\n  - { key: studio/a/film, width: 1, height: 1, version: 0123abcd, source: { name: first.mp4, sha256: x } }\n",
    );
    expect(() =>
      plan("a", { films: ["/f/second.mp4"], photos: [] }, doc, [], new Set(), () => "y"),
    ).toThrow("a already has a film, first.mp4: an album has one film");
  });

  test("a folder's films keep their stills out of the photos", () => {
    const dir = tempDir({
      "clip.mp4": "",
      "clip.jpg": "",
      "IMG_2.jpg": "",
      "IMG_10.jpg": "",
      ".DS_Store": "",
    });
    expect(folderFiles(dir)).toEqual({
      films: [join(dir, "clip.mp4")],
      photos: [join(dir, "IMG_2.jpg"), join(dir, "IMG_10.jpg")],
    });
  });
});

describe("the plan's printout", { tags: ["sanity"] }, () => {
  const entry: Entry = {
    kind: "images",
    key: "studio/a/01",
    width: 1,
    height: 1,
    version: "0123abcd",
    source: { name: "IMG_1.jpg", sha256: "x" },
  };
  test.each<[Step, boolean, string]>([
    [
      { do: "skip", file: "/f/IMG_1.jpg", entry },
      false,
      "skip     IMG_1.jpg  (studio/a/01, unchanged)",
    ],
    [
      { do: "add", file: "/f/IMG_2.jpg", key: "studio/a/02", film: false },
      false,
      "add      IMG_2.jpg  → studio/a/02",
    ],
    [
      { do: "replace", file: "/f/IMG_1.jpg", entry },
      false,
      "replace  IMG_1.jpg  → studio/a/01  (changed since 0123abcd)",
    ],
    [
      { do: "missing", file: "/f/IMG_1.jpg", entry, absent: ["studio/a/01/480-0123abcd.webp"] },
      false,
      "missing  IMG_1.jpg  → studio/a/01: upload 480-0123abcd.webp",
    ],
    [
      { do: "gone", entry },
      false,
      "gone     IMG_1.jpg  (studio/a/01: not in the folder, left alone; --prune removes it)",
    ],
    [{ do: "gone", entry }, true, "prune    IMG_1.jpg  (studio/a/01: entry and files removed)"],
  ])("%j", (step, prune, line) => {
    expect(describeStep(step, prune)).toBe(line);
  });
});

/** The bytes in a preview's data URI. */
const previewBytes = (uri: string): number =>
  Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64").length;

/** A plain photo of the given size. */
const still = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } })
    .jpeg()
    .toBuffer();

describe("blurred previews", { tags: ["sanity"] }, () => {
  test("a preview is a WebP data URI, 16 pixels wide and small enough to inline", async () => {
    const uri = await makePreview(await still(2600, 1733));
    expect(uri).toMatch(/^data:image\/webp;base64,/);
    expect(previewBytes(uri)).toBeLessThanOrEqual(PREVIEW_MAX_BYTES);
    const meta = await sharp(Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([PREVIEW_WIDTH, 11]);
  });

  test("a photo whose preview can't fit stops, naming the limit", async () => {
    const noise = await sharp({
      create: {
        width: 64,
        height: 8000,
        channels: 3,
        background: "#000000",
        noise: { type: "gaussian", mean: 128, sigma: 90 },
      },
    })
      .png()
      .toBuffer();
    await expect(makePreview(noise)).rejects.toThrow(`more than ${PREVIEW_MAX_BYTES} bytes`);
  });

  /** A media.yaml with one entry of each kind --previews meets. */
  const yaml = `images:
  - key: site/me
    width: 40
    height: 40
    widths: [40]
    alt: Me
    license: All rights reserved
  - key: studio/far/01
    width: 2600
    height: 1733
    widths: [960, 480]
    version: aaaaaaaa
    alt: Far
    license: All rights reserved
  - key: studio/far/02
    width: 10
    height: 10
    widths: [10]
    alt: Lost
    license: All rights reserved
  - key: studio/far/03
    width: 10
    height: 10
    widths: [10]
    placeholder: true
  - key: studio/far/04
    width: 10
    height: 10
    widths: [10]
    alt: Done
    license: All rights reserved
    preview: data:image/webp;base64,UklGRg==
films: []
`;

  test("--previews fills every photo with none, from the repo or the media host, uploading nothing", async () => {
    const dir = tempDir();
    const media = join(dir, "media.yaml");
    writeFileSync(media, yaml);
    mkdirSync(join(dir, "photos"));
    writeFileSync(join(dir, "photos", "me.webp"), await still(40, 40));
    const asked: string[] = [];
    const lines: string[] = [];
    const remote = await still(480, 320);
    const done = await previews({
      mediaYaml: media,
      photosDir: join(dir, "photos"),
      mediaBase: "https://media.example/",
      fetch: (url) => {
        asked.push(String(url));
        return Promise.resolve(new Response(new Uint8Array(remote)));
      },
      log: (l) => lines.push(l),
    });
    expect(done).toEqual(["site/me", "studio/far/01"]);
    // The smallest size is enough for 16 pixels.
    expect(asked).toEqual(["https://media.example/studio/far/01/480-aaaaaaaa.webp"]);
    expect(lines).toContain("skip     studio/far/02  (no file here or on the media host)");
    expect(lines.at(-1)).toMatch(/^done +2 preview/);
    // studio/far/02 is still without one, so the file is read as it is, not through the schema.
    const { images } = parse(readFileSync(media, "utf8")) as { images: { preview?: string }[] };
    expect(images.map((i) => (i.preview ? previewBytes(i.preview) > 0 : false))).toEqual([
      true,
      true,
      false,
      false,
      true,
    ]);
    // A second run has nothing to do and writes nothing.
    const before = readFileSync(media, "utf8");
    expect(
      await previews({ mediaYaml: media, photosDir: join(dir, "none"), log: () => {} }),
    ).toEqual([]);
    expect(readFileSync(media, "utf8")).toBe(before);
  });

  test("--previews stops on a media host error or a media.yaml with no images", async () => {
    const dir = tempDir();
    const media = join(dir, "media.yaml");
    writeFileSync(media, yaml.replace("  - key: site/me", "  - key: site/gone"));
    await expect(
      previews({
        mediaYaml: media,
        photosDir: dir,
        mediaBase: "https://media.example/",
        fetch: () => Promise.resolve(new Response("", { status: 404 })),
        log: () => {},
      }),
    ).rejects.toThrow("https://media.example/studio/far/01/480-aaaaaaaa.webp answered 404");
    writeFileSync(media, "films: []\n");
    withEnv({ PUBLIC_MEDIA_BASE: undefined });
    await expect(previews({ mediaYaml: media, log: () => {} })).rejects.toThrow(/no images list/);
    writeFileSync(media, yaml);
    await expect(
      previews({ mediaYaml: media, photosDir: join(dir, "none"), log: () => {} }),
    ).rejects.toThrow(/Set PUBLIC_MEDIA_BASE/);
  });

  test("every real photo in apps/web/src/content/media.yaml already has its preview", async () => {
    const printed = captureConsole();
    expect(await previews()).toEqual([]);
    expect(printed.log).toEqual(["Nothing to do: every photo has a preview."]);
    const sizes = mediaSchema
      .parse(parse(readFileSync("apps/web/src/content/media.yaml", "utf8")))
      .images.filter((i) => !i.placeholder)
      .map((i) => previewBytes(i.preview ?? ""));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((n) => n === 0 || n > PREVIEW_MAX_BYTES)).toEqual([]);
  });
});

describe("the command line", { tags: ["sanity"] }, () => {
  test.each([
    [["pics"], { folder: "pics" }],
    [["pics", "--album=a"], { folder: "pics", album: "a" }],
    [["pics", "--track", "t.gpx", "--shift=-01:00"], { track: "t.gpx", shift: "-01:00" }],
    [["pics", "--near-minutes", "10", "--near-km=0.5"], { nearMinutes: 10, nearKm: 0.5 }],
    [
      ["pics", "--allow-missing", "--strip-gps", "--prune", "--tags-only", "--yes"],
      {
        allowMissing: true,
        stripGps: true,
        prune: true,
        tagsOnly: true,
        yes: true,
      },
    ],
    [
      ["pics", "--credit", "Me", "--license=CC0", "--alt-file", "a.yaml"],
      {
        credit: "Me",
        license: "CC0",
        altFile: "a.yaml",
      },
    ],
    [["pics", "--album"], { album: undefined }],
  ])("%j", (argv, want) => {
    expect(parseArgs(argv)).toMatchObject(want);
  });

  test("no folder prints the usage", () => {
    expect(() => parseArgs(["--yes"])).toThrow(/^usage: media:studio <folder>/);
  });

  test("the CLI runs the sync, and prints an error and exits 1", async () => {
    const printed = captureConsole();
    const seen: string[] = [];
    expect(
      await cli(["pics"], async (o) => {
        seen.push(o.folder);
        return { steps: [], repairs: [], gaps: new Map(), uploaded: [], retired: [] };
      }),
    ).toBe(0);
    expect(seen).toEqual(["pics"]);
    expect(await cli([])).toBe(1);
    expect(printed.error[0]).toMatch(/^usage: /);
    expect(await cli(["x"], () => Promise.reject("plain"))).toBe(1);
    expect(printed.error[1]).toBe("plain");
    let backfilled = 0;
    expect(
      await cli(["--previews"], undefined, () => {
        backfilled++;
        return Promise.resolve([]);
      }),
    ).toBe(0);
    expect(backfilled).toBe(1);
    const swept: (boolean | undefined)[] = [];
    const sweep = async (o: { yes?: boolean | undefined } = {}): Promise<string[]> => {
      swept.push(o.yes);
      return [];
    };
    expect(await cli(["--clean"], undefined, undefined, sweep)).toBe(0);
    expect(await cli(["--clean", "--yes"], undefined, undefined, sweep)).toBe(0);
    expect(swept).toEqual([false, true]);
  });
});

describe("tag lists and keywords", { tags: ["sanity"] }, () => {
  test("a labels file with no media lists gives empty lists", () => {
    const dir = tempDir({ "labels.yaml": "orgs: []\n" });
    expect(readTagLists(join(dir, "labels.yaml"))).toEqual({ subject: [], people: [], theme: [] });
  });

  test("no files have no keywords", () => {
    expect(readKeywords([])).toEqual(new Map());
  });
});

const setup = async (album: string) => {
  const folder = join(tempDir(), album);
  mkdirSync(folder);
  await photo(
    folder,
    "IMG_1.jpg",
    { time: "2026:01:10 14:00:00", offset: "-03:00", lat: 1, lon: 1 },
    600,
  );
  const box = sandbox(album);
  const bucket = memory();
  const base = {
    folder,
    mediaYaml: box.media,
    studioDir: box.studioDir,
    labelsYaml: box.labelsYaml,
    storage: bucket,
    zoneAt: noZone,
  };
  return { folder, box, bucket, base };
};

describe("with exiftool and ffmpeg", { tags: ["regression"], timeout: TOOL_TIMEOUT }, () => {
  test("a film with no still and no ffmpeg stops with the fix in the message", async () => {
    const dir = tempDir({ "clip.mp4": "not a film" });
    withEnv({ PATH: tempDir() });
    await expect(makePoster(join(dir, "clip.mp4"), 640, join(dir, "p.jpg"))).rejects.toThrow(
      "clip.mp4 needs a poster: put a still named clip.jpg beside it, or install ffmpeg",
    );
  });

  test("a track from another day, or a photo that is gone, places nothing", async () => {
    const dir = tempDir({
      "old.gpx": `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
<trkpt lat="1" lon="2"><time>2020-01-10T17:00:00Z</time></trkpt><trkpt lat="1.1" lon="2.1"><time>2020-01-10T17:10:00Z</time></trkpt>
</trkseg></trk></gpx>`,
    });
    const file = await photo(dir, "IMG_1.jpg", { time: "2026:01:10 14:00:00" }, 32);
    const [p] = readPhotos([file]);
    // and a photo exiftool cannot read is passed over
    const gone = { ...(p as Photo), file: join(dir, "gone.jpg") };
    expect(trackPositions(join(dir, "old.gpx"))([p as Photo, gone])).toEqual(new Map());
  });

  test("a repaired time goes to the sidecar with its offset", async () => {
    const dir = tempDir();
    const file = await photo(dir, "IMG_1.jpg", {}, 32);
    const [p] = readPhotos([file]);
    writeSidecar(
      { ...(p as Photo), time: "2026:01:10 14:05:00", offset: "-03:00" },
      new Set(["time"]),
    );
    expect(exif(["-s3", "-XMP-exif:DateTimeOriginal", sidecarOf(file)]).trim()).toBe(
      "2026:01:10 14:05:00-03:00",
    );
    writeSidecar(
      { ...(p as Photo), time: "2026:01:11 09:00:00", offset: undefined },
      new Set(["offset"]),
    );
    expect(exif(["-s3", "-XMP-exif:DateTimeOriginal", sidecarOf(file)]).trim()).toBe(
      "2026:01:11 09:00:00",
    );
  });

  test("an empty track places nothing", async () => {
    const dir = tempDir({ "empty.gpx": "" });
    const file = await photo(dir, "IMG_1.jpg", { time: "2026:01:10 14:00:00" }, 32);
    const [p] = readPhotos([file]);
    expect(
      trackPositions(join(dir, "empty.gpx"))([p as Photo, { ...(p as Photo), time: undefined }]),
    ).toEqual(new Map());
  });

  test("a sidecar's repairs read over the original's, and an XMP time carries its offset", async () => {
    const dir = tempDir();
    const file = await photo(dir, "IMG_1.jpg", { lens: false }, 32);
    writeFileSync(sidecarOf(file), "");
    exif([
      "-q",
      "-overwrite_original",
      "-XMP-exif:DateTimeOriginal=2026:01:10 14:05:00-03:00",
      "-XMP-exif:GPSLatitude=1",
      "-XMP-exif:GPSLongitude=2",
      sidecarOf(file),
    ]);
    expect(readPhotos([file])[0]).toMatchObject({
      time: "2026:01:10 14:05:00",
      offset: "-03:00",
      lat: 1,
      lon: 2,
      lens: undefined,
    });
  });

  describe("a sync that asks", () => {
    test("a named album that doesn't exist, or an empty folder, stops the run", async () => {
      const { base, folder } = await setup("empty-folder");
      await expect(run({ ...base, album: "nowhere", log: () => undefined })).rejects.toThrow(
        /^No Studio album "nowhere"/,
      );
      rmSync(join(folder, "IMG_1.jpg"));
      await expect(run({ ...base, log: () => undefined })).rejects.toThrow(
        `No photos or films in ${folder}`,
      );
    });

    test("an album with no photo list gets one, numbered past its retired photos", async () => {
      const { base, box } = await setup("retired-only");
      writeFileSync(box.albumFile, "retired: [4]\n");
      await run({
        ...base,
        yes: true,
        altFile: join(tempDir({ "a.yaml": "IMG_1.jpg: A\n" }), "a.yaml"),
        log: () => undefined,
      });
      expect(parse(readFileSync(box.albumFile, "utf8"))).toEqual({
        retired: [4],
        photos: ["studio/retired-only/05"],
      });
    });

    test("--tags-only lists photos not uploaded yet, asks before retagging, and may find nothing", async () => {
      const { base, folder } = await setup("retag");
      const alts = join(tempDir({ "a.yaml": "IMG_1.jpg: A\nIMG_2.jpg: B\n" }), "a.yaml");
      await run({ ...base, yes: true, altFile: alts, log: () => undefined });
      const lines: string[] = [];
      const log = (l: string): number => lines.push(l);
      expect((await run({ ...base, tagsOnly: true, log })).uploaded).toEqual([]);
      expect(lines.at(-1)).toBe("Nothing to do: every uploaded photo's tags match its keywords.");
      exif([
        "-q",
        "-overwrite_original",
        "-XMP-lr:HierarchicalSubject=Subject|Penguin",
        join(folder, "IMG_1.jpg"),
      ]);
      await photo(
        folder,
        "IMG_2.jpg",
        { time: "2026:01:10 14:01:00", offset: "-03:00", lat: 1, lon: 1 },
        600,
      );
      await expect(run({ ...base, tagsOnly: true, log, ask: async () => "n" })).rejects.toThrow(
        "Stopped before changing anything",
      );
      expect(lines).toContain("not yet  IMG_2.jpg  (not uploaded: run without --tags-only)");
      expect(lines).toContain('retag    studio/retag/01  {"subject":["penguin"]}');
    });

    test("an album with a film block needs no note", async () => {
      const folder = join(tempDir(), "noted");
      mkdirSync(folder);
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=teal:s=64x36:d=1",
        "-pix_fmt",
        "yuv420p",
        join(folder, "clip.mp4"),
      ]);
      await sharp({ create: { width: 64, height: 36, channels: 3, background: "#123" } })
        .jpeg()
        .toFile(join(folder, "clip.jpg"));
      const box = sandbox("noted");
      writeFileSync(box.albumFile, "photos: []\nfilm: { key: studio/noted/film, dur: '0:01' }\n");
      const lines: string[] = [];
      await run({
        folder,
        yes: true,
        altFile: join(tempDir({ "a.yaml": "clip.mp4: A clip\n" }), "a.yaml"),
        mediaYaml: box.media,
        studioDir: box.studioDir,
        labelsYaml: box.labelsYaml,
        storage: memory(),
        log: (l) => lines.push(l),
        zoneAt: noZone,
      });
      expect(lines.some((l) => l.startsWith("note"))).toBe(false);
    });

    test("alt text is asked for, and an empty answer stops the run", async () => {
      const { base } = await setup("ask-alt");
      const questions: string[] = [];
      const answers = ["y", "  "];
      await expect(
        run({
          ...base,
          log: () => undefined,
          ask: async (q) => (questions.push(q), answers.shift() ?? ""),
        }),
      ).rejects.toThrow("IMG_1.jpg needs alt text");
      expect(questions).toEqual(["Go ahead with 1 change(s)? [y/N] ", "Alt text for IMG_1.jpg: "]);
    });

    test("--yes with no alt file stops, naming the photo", async () => {
      const { base } = await setup("yes-alt");
      await expect(run({ ...base, yes: true, log: () => undefined })).rejects.toThrow(
        "No alt text for IMG_1.jpg: add it to the alt file",
      );
    });

    test("a no stops before changing anything, and the log goes to the console", async () => {
      const printed = captureConsole();
      const { base, bucket } = await setup("say-no");
      await expect(run({ ...base, ask: async () => "n" })).rejects.toThrow(
        "Stopped before changing anything",
      );
      expect(bucket.objects.size).toBe(0);
      expect(printed.log[0]).toMatch(/^album say-no: 1 photo\(s\)/);
    });

    test("an answered alt text is recorded, and a pruned pair retires both numbers in order", async () => {
      const { folder, box, base } = await setup("prune-two");
      await photo(
        folder,
        "IMG_2.jpg",
        { time: "2026:01:10 14:01:00", offset: "-03:00", lat: 1, lon: 1 },
        600,
      );
      await photo(
        folder,
        "IMG_3.jpg",
        { time: "2026:01:10 14:02:00", offset: "-03:00", lat: 1, lon: 1 },
        600,
      );
      await run({
        ...base,
        log: () => undefined,
        ask: async (q) => (q.startsWith("Alt") ? "A photo" : "y"),
      });
      expect(entries(box.media).find((i) => i.key === "studio/prune-two/01")?.alt).toBe("A photo");
      rmSync(join(folder, "IMG_3.jpg"));
      rmSync(join(folder, "IMG_2.jpg"));
      await run({ ...base, yes: true, prune: true, log: () => undefined });
      expect(parse(readFileSync(box.albumFile, "utf8"))).toMatchObject({ retired: [2, 3] });
    });
  });

  test("a film uploads its video and poster, and a missing poster alone is uploaded again", async () => {
    const folder = join(tempDir(), "film-album");
    mkdirSync(folder);
    const film = join(folder, "clip.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=teal:s=320x180:d=1",
      "-pix_fmt",
      "yuv420p",
      film,
    ]);
    const box = sandbox("film-album");
    const bucket = memory();
    const lines: string[] = [];
    const base = {
      folder,
      yes: true,
      altFile: join(tempDir({ "alt.yaml": "clip.mp4: A clip\n" }), "alt.yaml"),
      mediaYaml: box.media,
      studioDir: box.studioDir,
      labelsYaml: box.labelsYaml,
      storage: bucket,
      log: (l: string) => lines.push(l),
      zoneAt: noZone,
    };
    await run(base);
    const keys = [...bucket.objects.keys()].toSorted();
    expect(keys).toEqual([
      expect.stringMatching(/^studio\/film-album\/film\/poster-[0-9a-f]{8}\.jpg$/),
      expect.stringMatching(/^studio\/film-album\/film\/video-[0-9a-f]{8}\.mp4$/),
    ]);
    expect(lines).toContain(
      `note     add a film: block to ${box.albumFile} for studio/film-album/film`,
    );
    bucket.objects.delete(keys[0] as string);
    const again = await run(base);
    expect(again.uploaded).toEqual([keys[0]]);
  });
});

/** A folder of three new photos for an album file with no photo list. */
const three = async (album: string) => {
  const { folder, box, bucket, base } = await setup(album);
  for (const n of [2, 3])
    // oxlint-disable-next-line no-await-in-loop -- exiftool writes one fixture at a time
    await photo(
      folder,
      `IMG_${n}.jpg`,
      { time: `2026:01:10 14:0${n}:00`, offset: "-03:00", lat: 1, lon: 1 },
      600,
    );
  writeFileSync(box.albumFile, "title: An album\n");
  return { folder, box, bucket, base };
};

/** A media.yaml and retired list in a temp folder, and a bucket holding the retired files. */
const retiredBox = (
  files: { file: string; since: string }[],
  media = "images: []\nfilms: []\n",
) => {
  const dir = tempDir({
    "media.yaml": media,
    "media-retired.yaml": `files:\n${files.map((f) => `  - { file: ${f.file}, since: ${f.since} }\n`).join("")}`,
  });
  const bucket = memory();
  for (const f of files) bucket.objects.set(f.file, new Uint8Array([1]));
  const lines: string[] = [];
  const go = (more: Partial<Parameters<typeof clean>[0]> = {}) =>
    clean({
      mediaYaml: join(dir, "media.yaml"),
      storage: bucket,
      log: (l) => lines.push(l),
      now: () => new Date("2027-02-01T00:00:00Z"),
      ...more,
    });
  return { dir, bucket, lines, go };
};

describe("media tool robustness", { tags: ["regression"] }, () => {
  test("neighbors either side of the antimeridian meet near it, not at 0", () => {
    expect(midpoint([-16, 179.9998], [-16.0002, -179.9998])).toEqual([-16.0001, -180]);
    expect(midpoint([10, 20], [12, 30])).toEqual([11, 25]);
    expect(midpoint([0, -179.99], [0, 179.97])).toEqual([0, 179.99]);
  });

  test("neighbors sharing a sequence number give no time, instead of an invalid one", () => {
    const photos = [
      rec("/a/A_0007.jpg", { time: "2026:01:10 14:00:00" }),
      rec("/b/B_0007.jpg", {}),
      rec("/c/C_0007.jpg", { time: "2026:01:10 15:00:00" }),
    ];
    expect(repair(photos, { zoneAt: noZone })).toEqual([]);
    expect(photos[1]?.time).toBeUndefined();
  });

  test("a film's still is found whatever the case of its extension", async () => {
    const dir = tempDir({ "clip.mp4": "not read", "IMG_1.jpg": "x" });
    await sharp({ create: { width: 64, height: 36, channels: 3, background: "#123" } })
      .jpeg()
      .toFile(join(dir, "clip.JPG"));
    expect(folderFiles(dir).photos.map((f) => basename(f))).toEqual(["IMG_1.jpg"]);
    const out = join(dir, "poster.jpg");
    await makePoster(join(dir, "clip.mp4"), 32, out);
    expect((await sharp(out).metadata()).width).toBe(32);
  });

  test("a failed first-frame poster leaves no temporary folder behind", async () => {
    const tmp = tempDir();
    const dir = tempDir({ "clip.mp4": "not a film" });
    withEnv({ PATH: tempDir(), TMPDIR: tmp });
    await expect(makePoster(join(dir, "clip.mp4"), 64, join(dir, "p.jpg"))).rejects.toThrow(
      /needs a poster/,
    );
    expect(readdirSync(tmp).filter((f) => f.startsWith("poster-"))).toEqual([]);
  });

  test("a film turned on its side is recorded at the size people see", async () => {
    const dir = tempDir();
    const film = join(dir, "clip.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=teal:s=320x180:d=1",
      "-pix_fmt",
      "yuv420p",
      "-metadata:s:v",
      "rotate=90",
      film,
    ]);
    exif(["-q", "-overwrite_original", "-Rotation=90", film]);
    expect(await entryFor(film, "studio/x/film", true)).toEqual(
      expect.objectContaining({ width: 180, height: 320 }),
    );
  });

  describe("a sync of several new photos", () => {
    test("an album with no photo list keeps every uploaded photo", async () => {
      const { box, base } = await three("no-list");
      await run({
        ...base,
        yes: true,
        altFile: join(
          tempDir({ "a.yaml": "IMG_1.jpg: A\nIMG_2.jpg: B\nIMG_3.jpg: C\n" }),
          "a.yaml",
        ),
        log: () => undefined,
      });
      expect(parse(readFileSync(box.albumFile, "utf8")).photos).toEqual([
        "studio/no-list/01",
        "studio/no-list/02",
        "studio/no-list/03",
      ]);
    });

    test("every alt text is asked for before the first upload", async () => {
      const { bucket, base } = await three("ask-first");
      const asked: number[] = [];
      await run({
        ...base,
        log: () => undefined,
        ask: async (q) => {
          if (q.startsWith("Alt text")) asked.push(bucket.objects.size);
          return q.startsWith("Alt text") ? "Words" : "y";
        },
      });
      expect(asked).toEqual([0, 0, 0]);
      expect(bucket.objects.size).toBeGreaterThan(0);
    });
  });

  describe("--clean", () => {
    test("keeps a file media.yaml names again, and takes it off the list", async () => {
      const { dir, bucket, lines, go } = retiredBox(
        [
          { file: "studio/a/01/480-aaaaaaaa.webp", since: "2026-12-01" },
          { file: "studio/a/02/480-bbbbbbbb.webp", since: "2026-12-01" },
          { file: "studio/a/03/480-cccccccc.webp", since: "2027-01-20" },
        ],
        "images:\n  - { key: studio/a/01, width: 1, height: 1, widths: [480], version: aaaaaaaa }\nfilms: []\n",
      );
      expect(await go({ yes: true })).toEqual(["studio/a/02/480-bbbbbbbb.webp"]);
      expect([...bucket.objects.keys()].toSorted()).toEqual([
        "studio/a/01/480-aaaaaaaa.webp",
        "studio/a/03/480-cccccccc.webp",
      ]);
      expect(lines).toContain(
        "keep     studio/a/01/480-aaaaaaaa.webp  (media.yaml names it again)",
      );
      expect(parse(readFileSync(join(dir, "media-retired.yaml"), "utf8"))).toEqual({
        files: [{ file: "studio/a/03/480-cccccccc.webp", since: "2027-01-20" }],
      });
    });

    test("asks first, and a no changes nothing; with nothing due it does nothing", async () => {
      const { bucket, go } = retiredBox([
        { file: "studio/a/02/480-bbbbbbbb.webp", since: "2026-12-01" },
      ]);
      await expect(go({ ask: async () => "n" })).rejects.toThrow(
        "Stopped before changing anything",
      );
      expect(bucket.objects.size).toBe(1);
      expect(await go({ now: () => new Date("2026-12-02T00:00:00Z") })).toEqual([]);
      expect(await go({ ask: async () => "y" })).toEqual(["studio/a/02/480-bbbbbbbb.webp"]);
    });

    test("with no list yet, or an empty one, there is nothing to clean", async () => {
      const printed = captureConsole();
      // The defaults: the repo's own media.yaml, and no retired list beside it yet.
      expect(await clean()).toEqual([]);
      expect(printed.log.at(-1)).toBe("Nothing to clean.");
      const dir = tempDir({
        "media.yaml": "images: []\nfilms: []\n",
        "media-retired.yaml": "# none\n",
      });
      expect(
        await clean({
          mediaYaml: join(dir, "media.yaml"),
          storage: memory(),
          log: () => undefined,
        }),
      ).toEqual([]);
    });

    test("deletes through the driver the environment names", async () => {
      captureConsole();
      withEnv({ MEDIA_DRIVER: undefined });
      const { go } = retiredBox([{ file: "studio/zz/99/480-zzzzzzzz.webp", since: "2026-12-01" }]);
      expect(await go({ storage: undefined, log: undefined, yes: true })).toEqual([
        "studio/zz/99/480-zzzzzzzz.webp",
      ]);
    });
  });
});
