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
import { basename, dirname, join } from "node:path";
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
  HOME_FIELDS,
  cameraName,
  countryPins,
  dropPlace,
  lineParts,
  lookupLine,
  lookupPlaces,
  lookupAt,
  placeLabel,
  placeOf,
  publicFilm,
  putPlace,
  townNamed,
  releaseFiles,
  shutterOf,
  details,
  parseLookup,
  targetOf,
  type Lookup,
  type Place,
  madeOf,
  versionFor,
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
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { tempDir } from "@markurtz/testing/fs";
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

  test("an album photo lists every field still missing, and a photo taken at home only its camera and time", () => {
    const p = rec("/a/1.jpg", { lens: undefined, time: "2026:01:10 12:00:00" });
    expect(gaps(p)).toEqual(["lens", "offset", "location"]);
    expect(gaps(p, HOME_FIELDS)).toEqual([]);
    expect(gaps({ ...p, camera: undefined, time: undefined }, HOME_FIELDS)).toEqual([
      "camera",
      "time",
    ]);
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

/** Tests that run exiftool, sharp or ffmpeg for real: up to 10 s here, and a slow runner takes three times longer. */
const TOOL_TIMEOUT = 60_000;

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
          version: versionFor(one?.source?.sha256 as string, madeOf(false)),
          alt: "A ship",
          license: "CC BY-NC 4.0",
          camera: "Sony ILCE-7M4",
          lens: "FE 24-70mm F2.8 GM II",
          exposure: { focal: 35, aperture: 4, shutter: "1/500", iso: 200 },
        }),
      );
      expect(one?.exactLocation).toBeUndefined();
      // Far from any town, each photo takes the album's own place, with no pin, in the album file.
      expect(parse(readFileSync(box.albumFile, "utf8")).places).toEqual([
        {
          name: "The Antarctic Peninsula",
          photos: images.filter((i) => i.source).map((i) => i.key),
        },
      ]);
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

      // Every size keeps the camera, lens, settings and time with offset, repairs included, but
      // never the location.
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
            "-FNumber",
            "-GPS:all",
            "-XMP:all",
            file,
          ]),
        ) as Record<string, unknown>[];
        expect(tags).toEqual({
          SourceFile: file,
          Make: "Sony",
          Model: "ILCE-7M4",
          LensModel: "FE 24-70mm F2.8 GM II",
          DateTimeOriginal: "2026:01:10 14:10:00",
          OffsetTimeOriginal: "-03:00",
          FNumber: 4,
        });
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
          release: () => undefined,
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
        "note     4 retired file(s) are past 30 days: mise run //tools/media:studio --clean deletes them",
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
    expect(parse(readFileSync(box.albumFile, "utf8")).photos).toEqual(["studio/gaps/01"]);
  });

  test("every size loses the location, unless --keep-gps names the photo", async () => {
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
      lookupAt: () => undefined,
    });
    const file = join(mkdtempSync(join(tmpdir(), "private-out-")), "out.webp");
    writeFileSync(file, [...bucket.objects.values()][0] as Uint8Array);
    expect(exif(["-s3", "-GPSLatitude", "-Make", file]).trim()).toBe("Sony");

    // Kept on request: new files under a new version, the entry says so, and the old ones retire.
    const kept = await run({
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
      lookupAt: () => undefined,
      keepGps: ["IMG_1.jpg"],
    });
    expect(kept.steps.map((s) => s.do)).toEqual(["replace"]);
    const entry = entries(box.media).find((i) => i.source?.name === "IMG_1.jpg");
    expect(entry?.exactLocation).toBe(true);
    writeFileSync(file, bucket.objects.get(kept.uploaded[0] as string) as Uint8Array);
    expect(exif(["-s3", "-n", "-GPSLatitude", file]).trim()).toBe("40.7");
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
      "replace  IMG_1.jpg  → studio/a/01  (changed or made a new way since 0123abcd)",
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
      [
        "pics",
        "--allow-missing",
        "--keep-gps",
        "A.jpg",
        "--keep-gps=B.jpg",
        "--prune",
        "--tags-only",
        "--yes",
      ],
      {
        allowMissing: true,
        keepGps: ["A.jpg", "B.jpg"],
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
    [
      ["pics", "--project", "desk", "--recipe=chili", "--post", "p", "--place", "Antarctica"],
      { project: "desk", recipe: "chili", post: "p", place: "Antarctica" },
    ],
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
    const looked: (boolean | undefined)[] = [];
    const look = async (o: { yes?: boolean | undefined } = {}): Promise<string[]> => {
      looked.push(o.yes);
      return [];
    };
    expect(await cli(["--places", "--yes"], undefined, undefined, undefined, look)).toBe(0);
    expect(looked).toEqual([true]);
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
      expect(parse(readFileSync(box.albumFile, "utf8"))).toMatchObject({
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
    // A film made the old way is made again: its location comes out, under a new version.
    const doc = parseDocument(readFileSync(box.media, "utf8"));
    const filmNode = (doc.get("films") as YAMLSeq<YAMLMap>).items.find(
      (i) => i.get("key") === "studio/film-album/film",
    ) as YAMLMap;
    filmNode.set("version", "0123abcd");
    writeFileSync(box.media, doc.toString({ lineWidth: 0 }));
    const remade = await run(base);
    expect(remade.steps.map((s) => s.do)).toEqual(["replace"]);
    expect(remade.uploaded).toHaveLength(2);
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
      release: () => undefined,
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

  // Three photos go through every size: on a slow runner that takes longer than the default.
  describe("a sync of several new photos", { timeout: TOOL_TIMEOUT }, () => {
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
          release: () => undefined,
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

const antarctica: Place = { name: "Antarctica" };
/** What the lookup finds, some km away. */
const near = (km: number, more: Partial<Lookup> = {}): Lookup => ({
  town: "Ísafjörður",
  region: "Westfjords",
  country: "Iceland",
  pin: [66.0747, -23.1351],
  km,
  ...more,
});

describe("places", { tags: ["sanity"] }, () => {
  test("a town within 50 km names the place, its region within 250 km, else the album's own", () => {
    expect(placeOf(near(12), antarctica)).toEqual({
      name: "Ísafjörður",
      country: "Iceland",
      pin: [66.0747, -23.1351],
    });
    expect(placeOf(near(50.1), antarctica)).toEqual(
      expect.objectContaining({ name: "Westfjords" }),
    );
    expect(placeOf(near(120, { region: undefined }), antarctica).name).toBe("Iceland");
    expect(placeOf(near(250.1), antarctica)).toBe(antarctica);
    expect(placeOf(undefined, antarctica)).toBe(antarctica);
    expect(placeOf(near(10, { town: undefined }), antarctica)).toBe(antarctica);
    expect(placeLabel({ name: "Seltjarnarnes", country: "Iceland" })).toBe(
      "Seltjarnarnes, Iceland",
    );
  });

  test("exiftool's answer reads as a town, its country and pin, or as nothing found", () => {
    expect(
      parseLookup({
        GeolocationCity: "Paris",
        GeolocationRegion: "",
        GeolocationCountry: "France",
        GeolocationPosition: "48.8535 2.3487",
        GeolocationDistance: 3.2,
      }),
    ).toEqual({ town: "Paris", country: "France", pin: [48.8535, 2.3487], km: 3.2 });
    expect(parseLookup({ GeolocationDistance: 9 })).toEqual({ km: 9 });
    expect(parseLookup({ SourceFile: "/dev/null" })).toBeUndefined();
  });

  test("a photo is filed under one place, and a place with no photos left goes", () => {
    const doc = parseDocument("photos: []\n");
    putPlace(doc, "studio/a/01", { name: "Paris", country: "France", pin: [48.85, 2.35] });
    putPlace(doc, "studio/a/02", { name: "Paris", country: "France", pin: [48.85, 2.35] });
    putPlace(doc, "studio/a/03", { name: "Antarctica" });
    putPlace(doc, "studio/a/01", { name: "Nice", country: "France" });
    expect(doc.toJS().places).toEqual([
      { name: "Paris", country: "France", pin: [48.85, 2.35], photos: ["studio/a/02"] },
      { name: "Antarctica", photos: ["studio/a/03"] },
      { name: "Nice", country: "France", photos: ["studio/a/01"] },
    ]);
    putPlace(doc, "studio/a/03", undefined);
    dropPlace(doc, "studio/a/02");
    dropPlace(doc, "studio/a/01");
    expect(doc.toJS()).toEqual({ photos: [] });
  });
});

describe("camera details", { tags: ["sanity"] }, () => {
  test.each([
    ["Canon", "Canon EOS R8", "Canon EOS R8"],
    ["Sony", "ILCE-7M4", "Sony ILCE-7M4"],
    [undefined, "iPhone 16 Pro", "iPhone 16 Pro"],
    ["Apple", undefined, "Apple"],
    [undefined, undefined, undefined],
  ])("%s and %s make %s", (make, model, want) => {
    expect(cameraName(make, model)).toBe(want);
  });

  test.each([
    [0.002, "1/500"],
    [1 / 3, "0.33s"],
    [0.25, "1/4"],
    [2, "2s"],
    [30, "30s"],
  ])("%s seconds is %s", (seconds, want) => {
    expect(shutterOf(seconds)).toBe(want);
  });

  test("a photo whose camera recorded no settings has none", async () => {
    const file = await photo(tempDir(), "IMG_1.jpg", { exposure: false }, 32);
    expect(readPhotos([file])[0]?.exposure).toBeUndefined();
    expect(details(readPhotos([file])[0])).toEqual({
      taken: undefined,
      camera: "Sony ILCE-7M4",
      lens: "FE 24-70mm F2.8 GM II",
      exposure: undefined,
    });
  });

  test("the site's schema takes the details and an album's places, and refuses a bad shutter", () => {
    const image = {
      key: "lab/projects/desk/01",
      width: 10,
      height: 10,
      widths: [10],
      version: "0123abcd",
      alt: "A desk",
      license: "CC BY-NC 4.0",
      preview: "data:image/webp;base64,AAAA",
      camera: "Canon EOS R8",
      lens: "RF24-240mm F4-6.3 IS USM",
      exposure: { focal: 35, aperture: 4, shutter: "1/500", iso: 200 },
    };
    expect(mediaSchema.safeParse({ images: [image], films: [] }).success).toBe(true);
    expect(
      mediaSchema.safeParse({
        images: [{ ...image, exposure: { shutter: "fast" } }],
        films: [],
      }).success,
    ).toBe(false);
    expect(
      mediaSchema.safeParse({ images: [{ ...image, key: "workshop/desk/01" }], films: [] }).success,
    ).toBe(false);
  });
});

/** The version a photo made today has. */
const madeToday = (_e: Entry, hash: string): string => versionFor(hash, madeOf(false));

describe("versions", { tags: ["sanity"] }, () => {
  test("the way a file is made is part of its version", () => {
    const source = "a".repeat(64);
    const versions = [
      versionFor(source, madeOf(false)),
      versionFor(source, madeOf(false, true)),
      versionFor(source, madeOf(true)),
      versionFor("b".repeat(64), madeOf(false)),
    ];
    expect(new Set(versions).size).toBe(4);
    expect(versions.every((v) => /^[0-9a-f]{8}$/.test(v))).toBe(true);
    expect(versionFor(source, madeOf(false))).toBe(versions[0]);
  });

  test("an entry made the old way is replaced, though its source is the same", () => {
    const doc = parseDocument(`images:
  - { key: studio/a/01, width: 1, height: 1, widths: [480], version: aaaaaaaa, source: { name: A.jpg, sha256: ${sha("a")} }, alt: A, license: L }
films: []
`);
    const steps = plan(
      "a",
      { films: [], photos: ["/f/A.jpg"] },
      doc,
      [],
      new Set(),
      () => sha("a"),
      [],
      madeToday,
    );
    expect(steps.map((s) => s.do)).toEqual(["replace"]);
    // Without a check of the version, only the source counts.
    expect(
      plan("a", { films: [], photos: ["/f/A.jpg"] }, doc, [], new Set(), () => sha("a")).map(
        (s) => s.do,
      ),
    ).toEqual(["missing"]);
  });
});

const releaseMedia = `images:
- { key: studio/a/01, width: 1, height: 1, widths: [480, 960], version: 0123abcd }
films:
- { key: studio/a/film, width: 1, height: 1, version: 89abcdef }
`;
/** A git that knows some tags and files. */
const git =
  (tags: string, files: Record<string, string>) =>
  (args: readonly string[]): string => {
    if (args[0] === "tag") return tags;
    const text = files[String(args[1])];
    if (text === undefined) throw new Error("no such path");
    return text;
  };

describe("the newest release's files", { tags: ["sanity"] }, () => {
  test("are read from its media.yaml, in the old place for an older release", () => {
    const now = releaseFiles(
      git("v0.3.0\nv0.2.1\n", { "v0.3.0:apps/web/src/content/media.yaml": releaseMedia }),
    );
    expect(now?.tag).toBe("v0.3.0");
    expect([...(now?.files ?? [])].toSorted()).toEqual([
      "studio/a/01/480-0123abcd.webp",
      "studio/a/01/960-0123abcd.webp",
      "studio/a/film/poster-89abcdef.jpg",
      "studio/a/film/video-89abcdef.mp4",
    ]);
    expect(
      releaseFiles(git("v0.1.0\n", { "v0.1.0:src/content/media.yaml": releaseMedia }))?.tag,
    ).toBe("v0.1.0");
  });

  test("are none with no release tag, and a release with no media.yaml stops the clean", () => {
    expect(releaseFiles(git("", {}))).toBeUndefined();
    expect(() => releaseFiles(git("v9.9.9\n", {}))).toThrow(
      "v9.9.9 has no media.yaml: can't tell which files the live site uses",
    );
  });

  test("--clean keeps a file the newest release names, however long ago it was retired", async () => {
    const dir = tempDir({
      "media.yaml": "images: []\nfilms: []\n",
      "media-retired.yaml": `files:
  - { file: studio/a/01/480-0123abcd.webp, since: "2026-01-01" }
  - { file: studio/b/01/480-00000000.webp, since: "2026-01-01" }
`,
    });
    const bucket = memory();
    await bucket.put("studio/a/01/480-0123abcd.webp", new Uint8Array([1]), "image/webp");
    await bucket.put("studio/b/01/480-00000000.webp", new Uint8Array([1]), "image/webp");
    const lines: string[] = [];
    const deleted = await clean({
      release: () => ({ tag: "v0.2.1", files: new Set(["studio/a/01/480-0123abcd.webp"]) }),
      mediaYaml: join(dir, "media.yaml"),
      storage: bucket,
      yes: true,
      log: (l) => lines.push(l),
      now: () => new Date("2027-06-01T00:00:00Z"),
    });
    expect(deleted).toEqual(["studio/b/01/480-00000000.webp"]);
    expect(bucket.objects.has("studio/a/01/480-0123abcd.webp")).toBe(true);
    expect(lines).toContain(
      "wait     studio/a/01/480-0123abcd.webp  (v0.2.1, the newest release, still uses it)",
    );
    // It stays on the list, for a later clean once a newer release has dropped it.
    expect(parse(readFileSync(join(dir, "media-retired.yaml"), "utf8"))).toEqual({
      files: [{ file: "studio/a/01/480-0123abcd.webp", since: "2026-01-01" }],
    });
  });

  test("--clean with no release tag says how to fetch them", async () => {
    const dir = tempDir({ "media.yaml": "images: []\nfilms: []\n" });
    const lines: string[] = [];
    await clean({
      release: () => undefined,
      mediaYaml: join(dir, "media.yaml"),
      storage: memory(),
      log: (l) => lines.push(l),
    });
    expect(lines[0]).toMatch(/^note +no release tag here: fetch the tags/);
  });
});

/** A content folder with one of each kind. */
const content = (): string =>
  tempDir({
    "studio/antarctica.yaml": "photos: []\n",
    "workshop/desk.yaml": "img: lab/projects/desk/01\n",
    "recipes/chili.yaml": "photos: []\n",
    "posts/2026-12-a-post/index.mdx": "---\ntitle: A post\n---\n",
    "posts/an-old-post.yaml": "title: An old post\n",
  });

describe("what a folder is for", { tags: ["sanity"] }, () => {
  test("an album by default, or a project, recipe or post by name", () => {
    const dir = content();
    expect(targetOf({}, "/pics/antarctica", dir)).toEqual({
      kind: "album",
      slug: "antarctica",
      prefix: "studio/antarctica/",
      file: join(dir, "studio/antarctica.yaml"),
    });
    expect(targetOf({ project: "desk" }, "/pics/x", dir)).toMatchObject({
      prefix: "lab/projects/desk/",
      file: join(dir, "workshop/desk.yaml"),
    });
    expect(targetOf({ recipe: "chili" }, "/pics/x", dir).prefix).toBe("lab/recipes/chili/");
    expect(targetOf({ post: "2026-12-a-post" }, "/pics/x", dir)).toMatchObject({
      prefix: "blog/2026-12-a-post/",
      file: join(dir, "posts/2026-12-a-post"),
    });
    expect(targetOf({ post: "an-old-post" }, "/pics/x", dir).file).toBe(
      join(dir, "posts/an-old-post.yaml"),
    );
  });

  test("two names, a missing file or a bad slug stop, naming it", () => {
    const dir = content();
    expect(() => targetOf({ album: "antarctica", project: "desk" }, "/p", dir)).toThrow(
      "Name one of --album, --project, --recipe and --post",
    );
    expect(() => targetOf({ recipe: "soup" }, "/p", dir)).toThrow(/^No recipe "soup"/);
    expect(() => targetOf({ project: "../desk" }, "/p", dir)).toThrow(/^No project/);
    expect(() => targetOf({}, "/pics/holiday", dir)).toThrow(
      '"holiday" is not a Studio album\'s slug',
    );
  });
});

/** A copy of the content with one Lab project, a recipe and a post, and its media.yaml. */
const home = async (): Promise<{
  folder: string;
  root: string;
  base: Parameters<typeof run>[0];
  bucket: ReturnType<typeof memory>;
  lines: string[];
}> => {
  const root = tempDir({
    "media.yaml": `images:
  - { key: lab/projects/desk/01, width: 800, height: 534, widths: [800], placeholder: true }
films: []
`,
    "labels.yaml": "media:\n  subject: []\n  people: []\n  theme: []\n",
    "studio/antarctica.yaml": "photos: []\n",
    "workshop/desk.yaml": "slug: desk\nimg: lab/projects/desk/01\n",
    "recipes/chili.yaml": "slug: chili\n",
    "posts/2026-12-a-post/index.mdx": "---\ntitle: A post\n---\n",
  });
  const folder = join(tempDir(), "covers");
  mkdirSync(folder);
  // Taken at home: no lens or location, which doesn't stop the run.
  await photo(folder, "IMG_1.jpg", { time: "2026:01:10 14:00:00", lens: false }, 600);
  await photo(folder, "IMG_2.jpg", { time: "2026:01:10 14:05:00", lat: 40.7, lon: -74 }, 600);
  const bucket = memory();
  const lines: string[] = [];
  return {
    folder,
    root,
    bucket,
    lines,
    base: {
      folder,
      yes: true,
      altFile: join(
        tempDir({ "a.yaml": "IMG_1.jpg: The desk\nIMG_2.jpg: Its drawer\n" }),
        "a.yaml",
      ),
      mediaYaml: join(root, "media.yaml"),
      studioDir: join(root, "studio"),
      labelsYaml: join(root, "labels.yaml"),
      storage: bucket,
      log: (l: string) => lines.push(l),
      zoneAt: noZone,
      lookupAt: () => {
        throw new Error("photos taken at home are never looked up");
      },
    },
  };
};

describe(
  "with exiftool: places and photos taken at home",
  {
    tags: ["sanity"],
    timeout: TOOL_TIMEOUT,
  },
  () => {
    test("the lookup names a town, a region, or nothing far out at sea and in Antarctica", async () => {
      const probe = await photo(tempDir(), "probe.jpg", {}, 32);
      const look = lookupAt(probe);
      const album: Place = { name: "The album" };
      // Petra: the town beside it.
      expect(placeOf(look(30.3285, 35.4444), album)).toEqual(
        expect.objectContaining({ name: "Wādī Mūsá", country: "Jordan" }),
      );
      // In the Westfjords, 53 km from the nearest town: its region.
      expect(placeOf(look(65.6, -23.2), album)).toEqual(
        expect.objectContaining({ name: "Westfjords", country: "Iceland" }),
      );
      // The Antarctic coast, over 1,100 km from a town in Chile, and the mid-Atlantic.
      expect(placeOf(look(-65.17, -64.14), album)).toBe(album);
      expect(placeOf(look(37, -40), album)).toBe(album);
      // About 200 km from any town: never a town's name.
      const remote = look(-75, 0);
      expect(placeOf(remote, album)).toBe(album);
    });

    test("an album photo's place is asked about once, kept for later photos, and never its spot", async () => {
      const folder = join(tempDir(), "iceland-2025");
      mkdirSync(folder);
      const at = { time: "2026:01:10 14:00:00", offset: "+00:00", lat: 64.15, lon: -21.94 };
      await photo(folder, "IMG_1.jpg", at, 600);
      const box = sandbox("iceland-2025");
      const bucket = memory();
      const questions: string[] = [];
      const base = {
        folder,
        altFile: join(tempDir({ "a.yaml": "IMG_1.jpg: One\nIMG_2.jpg: Two\n" }), "a.yaml"),
        mediaYaml: box.media,
        studioDir: box.studioDir,
        labelsYaml: box.labelsYaml,
        storage: bucket,
        log: () => undefined,
        zoneAt: noZone,
        ask: async (q: string) => {
          questions.push(q);
          return q.startsWith("Name for") ? "Reykjavík" : "y";
        },
      };
      writeFileSync(join(dirname(box.media), "place-names.yaml"), "names:\n");
      await run(base);
      expect(questions[0]).toBe('Name for Seltjarnarnes, Iceland (Enter keeps "Seltjarnarnes"): ');
      expect(parse(readFileSync(join(dirname(box.media), "place-names.yaml"), "utf8"))).toEqual({
        names: { "Seltjarnarnes, Iceland": "Reykjavík" },
      });
      await photo(folder, "IMG_2.jpg", { ...at, time: "2026:01:10 15:00:00" }, 600);
      questions.length = 0;
      await run(base);
      expect(questions).toEqual(["Go ahead with 1 change(s)? [y/N] "]);
      // Enter keeps the name found, and that's remembered too.
      await photo(
        folder,
        "IMG_3.jpg",
        { ...at, time: "2026:01:11 09:00:00", lat: 66.07, lon: -23.13 },
        600,
      );
      writeFileSync(base.altFile, "IMG_1.jpg: One\nIMG_2.jpg: Two\nIMG_3.jpg: Three\n");
      await run({ ...base, ask: async (q) => (q.startsWith("Name for") ? "" : "y") });
      expect(
        parse(readFileSync(join(dirname(box.media), "place-names.yaml"), "utf8")).names,
      ).toEqual({ "Seltjarnarnes, Iceland": "Reykjavík", "Ísafjörður, Iceland": "Ísafjörður" });
      const places = parse(readFileSync(box.albumFile, "utf8")).places as {
        name: string;
        pin: number[];
        photos: string[];
      }[];
      expect(places).toHaveLength(2);
      expect(places[0]).toMatchObject({ name: "Reykjavík", country: "Iceland" });
      expect(places[0]?.photos).toHaveLength(2);
      // The pin is the town's, not where the photo was taken.
      expect(places[0]?.pin).not.toEqual([64.15, -21.94]);
    });

    test("--place names the place of every photo in the run", async () => {
      const { base, box } = await setup("drifting");
      await run({
        ...base,
        yes: true,
        place: "The Drake Passage",
        altFile: join(tempDir({ "a.yaml": "IMG_1.jpg: Sea\n" }), "a.yaml"),
        log: () => undefined,
      });
      expect(parse(readFileSync(box.albumFile, "utf8")).places).toEqual([
        { name: "The Drake Passage", photos: ["studio/drifting/01"] },
      ]);
    });

    test("a Lab project's cover fills its placeholder, the rest follow it, and none keeps a location", async () => {
      const { root, base, bucket } = await home();
      const result = await run({ ...base, project: "desk" });
      expect(result.steps.map((s) => ("key" in s ? s.key : ""))).toEqual([
        "lab/projects/desk/01",
        "lab/projects/desk/02",
      ]);
      expect(parse(readFileSync(join(root, "workshop/desk.yaml"), "utf8"))).toEqual({
        slug: "desk",
        img: "lab/projects/desk/01",
        photos: ["lab/projects/desk/02"],
      });
      const images = entries(join(root, "media.yaml"));
      expect(images.map((i) => i.key)).toEqual(["lab/projects/desk/01", "lab/projects/desk/02"]);
      expect(images[0]).toMatchObject({ camera: "Sony ILCE-7M4", alt: "The desk" });
      expect(images[0]?.lens).toBeUndefined();
      const out = join(tempDir(), "out.webp");
      for (const bytes of bucket.objects.values()) {
        writeFileSync(out, bytes);
        expect(exif(["-s3", "-GPS:all", out]).trim()).toBe("");
      }
    });

    test("a recipe's photos go in its list, and a post's keys are printed with its file untouched", async () => {
      const { root, base, lines } = await home();
      await run({ ...base, recipe: "chili" });
      expect(parse(readFileSync(join(root, "recipes/chili.yaml"), "utf8"))).toEqual({
        slug: "chili",
        photos: ["lab/recipes/chili/01", "lab/recipes/chili/02"],
      });
      lines.length = 0;
      await run({ ...base, post: "2026-12-a-post" });
      expect(lines.filter((l) => l.startsWith("key "))).toEqual([
        "key      IMG_1.jpg  blog/2026-12-a-post/01",
        "key      IMG_2.jpg  blog/2026-12-a-post/02",
      ]);
      expect(readFileSync(join(root, "posts/2026-12-a-post/index.mdx"), "utf8")).toBe(
        "---\ntitle: A post\n---\n",
      );
      // A post's photo gone from the folder is pruned from media.yaml alone.
      rmSync(join(base.folder, "IMG_2.jpg"));
      await run({ ...base, post: "2026-12-a-post", prune: true });
      expect(entries(join(root, "media.yaml")).map((i) => i.key)).not.toContain(
        "blog/2026-12-a-post/02",
      );
    });

    test("a film, --keep-gps or --place outside an album stops before anything changes", async () => {
      const { folder, base, bucket } = await home();
      await expect(run({ ...base, project: "desk", keepGps: ["IMG_2.jpg"] })).rejects.toThrow(
        /^--keep-gps and --place are for Studio albums/,
      );
      await expect(run({ ...base, recipe: "chili", place: "Home" })).rejects.toThrow(
        /^--keep-gps and --place are for Studio albums/,
      );
      writeFileSync(join(folder, "clip.mp4"), "a film");
      await expect(run({ ...base, project: "desk" })).rejects.toThrow(
        "Only a Studio album has a film: take clip.mp4 out",
      );
      expect(bucket.objects.size).toBe(0);
    });

    test("--keep-gps must name a photo in the folder", async () => {
      const { base } = await setup("keep-what");
      await expect(run({ ...base, yes: true, keepGps: ["NOPE.jpg"] })).rejects.toThrow(
        /^--keep-gps NOPE\.jpg: no such photo/,
      );
    });
  },
);

describe(
  "with exiftool and ffmpeg: a film's location",
  {
    tags: ["regression"],
    timeout: TOOL_TIMEOUT,
  },
  () => {
    test("a published film loses the location its camera recorded, unless kept", () => {
      const dir = tempDir();
      const film = join(dir, "clip.mp4");
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=teal:s=64x36:d=1",
        "-pix_fmt",
        "yuv420p",
        film,
      ]);
      exif(["-q", "-overwrite_original", "-Keys:GPSCoordinates=40.7, -74, 10", film]);
      expect(exif(["-s3", "-n", "-GPSCoordinates", film]).trim()).not.toBe("");
      const out = publicFilm(film, join(dir, "public.mp4"));
      expect(out).toBe(join(dir, "public.mp4"));
      expect(exif(["-s3", "-GPSCoordinates", "-GPSLatitude", out]).trim()).toBe("");
      expect(publicFilm(film, join(dir, "kept.mp4"), true)).toBe(film);
    });
  },
);

/** Towns a fake lookup knows, by name and then by name and country. */
const TOWNS: Record<string, Place> = {
  Rome: { name: "Rome", country: "Italy", pin: [41.89, 12.51] },
  Ushuaia: { name: "Ushuaia", country: "Argentina", pin: [-54.8, -68.3] },
  "Buenos Aires,Argentina": { name: "Buenos Aires", country: "Argentina", pin: [-34.6, -58.4] },
  "Ushuaia,Argentina": { name: "Ushuaia", country: "Argentina", pin: [-54.8, -68.3] },
  Kahului: { name: "Kahului", country: "United States", pin: [20.89, -156.47] },
};
const fakeTown = (name: string, country?: string): Place | undefined =>
  TOWNS[country ? `${name},${country}` : name];
const PINS = new Map<string, [number, number]>([
  ["Argentina", [-38, -63]],
  ["Iceland", [65, -19]],
  ["Greenland", [72, -40]],
  ["Norway", [64, 12]],
  ["Sweden", [62, 16]],
  ["United States of America", [39, -98]],
]);

describe("place lines", { tags: ["sanity"] }, () => {
  test("a line splits into the places it names, less a leading the", () => {
    expect(lineParts("Rome, Pompeii, the Amalfi Coast and Mykonos")).toEqual([
      "Rome",
      "Pompeii",
      "Amalfi Coast",
      "Mykonos",
    ]);
    expect(lineParts("Slovenia, with a day in Croatia")).toEqual(["Slovenia", "Croatia"]);
    expect(lineParts("Egypt, from the pyramids to the Valley of the Kings")).toEqual([
      "Egypt",
      "pyramids",
      "Valley of the Kings",
    ]);
  });

  test("a country the line names settles its towns, and isn't a town itself", () => {
    expect(lookupLine("Buenos Aires and Ushuaia, Argentina", fakeTown, PINS)).toEqual({
      found: [TOWNS["Buenos Aires,Argentina"], TOWNS["Ushuaia,Argentina"]],
      missed: [],
    });
  });

  test("a line with no country looks each town up on its own, once", () => {
    expect(lookupLine("Rome, Rome and Pompeii", fakeTown, PINS)).toEqual({
      found: [TOWNS["Rome"]],
      missed: ["Pompeii"],
    });
  });

  test("a country with no town found in it is a place of its own", () => {
    expect(lookupLine("Norway, Sweden and Iceland's Westfjords", fakeTown, PINS).found).toEqual([
      { name: "Norway", country: "Norway", pin: [64, 12] },
      { name: "Sweden", country: "Sweden", pin: [62, 16] },
      { name: "Iceland", country: "Iceland", pin: [65, -19] },
    ]);
    expect(lookupLine("Maine, United States", fakeTown, PINS).found).toEqual([
      { name: "United States", country: "United States", pin: [39, -98] },
    ]);
  });

  test("a line naming nothing on the map comes to nothing", () => {
    expect(lookupLine("The Antarctic Peninsula", fakeTown, PINS)).toEqual({
      found: [],
      missed: ["Antarctic Peninsula"],
    });
  });

  test("a country's pin is the middle of its largest outline", () => {
    const dir = tempDir({
      "countries.json": JSON.stringify([
        {
          n: "Squareland",
          p: [
            [
              [0, 0],
              [1, 0],
            ],
            [
              [10, 20],
              [14, 20],
              [14, 30],
              [10, 30],
            ],
          ],
        },
        { n: "Nowhere", p: [] },
      ]),
    });
    expect([...countryPins(join(dir, "countries.json"))]).toEqual([["Squareland", [25, 12]]]);
    expect(countryPins().get("Iceland")?.[0]).toBeGreaterThan(63);
  });
});

const placeAlbums = (): string =>
  tempDir({
    "a.yaml": 'slug: a\nplace: "Rome and Pompeii"\n',
    "b.yaml": "slug: b\nplace: Maui\n",
    "c.yaml": "slug: c\nplace: Qwxz and Zzyx\n",
    "d.yaml": "slug: d\nplace: Rome\nplaces:\n  - { name: Rome, photos: [] }\n",
    "e.yaml": "slug: e\n",
    "notes.txt": "not an album",
  });
const placeCountries = (): string =>
  join(
    tempDir({
      "c.json": JSON.stringify([
        {
          n: "Italy",
          p: [
            [
              [12, 41],
              [14, 43],
            ],
          ],
        },
      ]),
    }),
    "c.json",
  );

describe("--places", { tags: ["sanity"] }, () => {
  test("asks for each part it can't find, shows the places, and saves them once told yes", async () => {
    const dir = placeAlbums();
    const lines: string[] = [];
    const answers = ["Kahului", "", "Narnia", "Italy", "y"];
    const asked: string[] = [];
    const done = await lookupPlaces({
      studioDir: dir,
      countriesJson: placeCountries(),
      town: fakeTown,
      ask: async (q) => {
        asked.push(q);
        return answers.shift() ?? "";
      },
      log: (l) => lines.push(l),
    });
    expect(done).toEqual(["a", "c"]);
    expect(asked[0]).toBe(
      'a: no town called "Pompeii". A nearby town or its country, or Enter to leave it out: ',
    );
    expect(parse(readFileSync(join(dir, "a.yaml"), "utf8")).places).toEqual([
      { name: "Rome", country: "Italy", pin: [41.89, 12.51], photos: [] },
      { name: "Kahului", country: "United States", pin: [20.89, -156.47], photos: [] },
    ]);
    expect(readFileSync(join(dir, "a.yaml"), "utf8")).toContain("pin: [ 41.89, 12.51 ]");
    expect(lines).toContain("skip     \"Narnia\" isn't in exiftool's list either");
    expect(parse(readFileSync(join(dir, "c.yaml"), "utf8")).places).toEqual([
      { name: "Italy", country: "Italy", pin: [42, 13], photos: [] },
    ]);
    expect(lines).toContain('none     b  ("Maui" names no town or country on the map)');
    expect(lines.at(-1)).toBe(`done     2 album(s); review and commit ${dir}`);
  });

  test("a no saves nothing; with --yes it asks nothing; then there's nothing left to do", async () => {
    const dir = placeAlbums();
    const o = {
      studioDir: dir,
      countriesJson: placeCountries(),
      town: fakeTown,
      log: () => undefined,
    };
    await expect(lookupPlaces({ ...o, ask: async () => "" })).rejects.toThrow(
      "Stopped before changing anything",
    );
    expect(readFileSync(join(dir, "a.yaml"), "utf8")).not.toContain("places");
    expect(await lookupPlaces({ ...o, yes: true })).toEqual(["a"]);
    const lines: string[] = [];
    const empty = tempDir({ "d.yaml": "slug: d\nplace: Rome\nplaces: []\n" });
    expect(await lookupPlaces({ ...o, studioDir: empty, log: (l) => lines.push(l) })).toEqual([]);
    expect(lines).toEqual(["Nothing to do: every album has its places."]);
  });

  test(
    "by default reads the site's albums and asks exiftool, and prints what it found",
    async () => {
      const printed = captureConsole();
      const dir = placeAlbums();
      expect(
        await lookupPlaces({ studioDir: dir, countriesJson: placeCountries(), yes: true }),
      ).toEqual(["a"]);
      expect(parse(readFileSync(join(dir, "a.yaml"), "utf8")).places[0].country).toBe("Italy");
      expect(printed.log.at(-1)).toMatch(/^done {5}1 album/);
    },
    TOOL_TIMEOUT,
  );

  test(
    "exiftool finds a town by name, the largest of several, and nothing for a made-up one",
    async () => {
      const probe = await photo(mkdtempSync(join(tmpdir(), "towns-")), "probe.jpg", {}, 32);
      const town = townNamed(probe);
      expect(town("Reykjavík")).toMatchObject({ name: "Reykjavík", country: "Iceland" });
      expect(town("Rome")).toMatchObject({ name: "Rome", country: "Italy" });
      expect(town("Rome", "Italy")?.pin?.[0]).toBeCloseTo(41.89, 1);
      expect(town("Qwxzyville")).toBeUndefined();
    },
    TOOL_TIMEOUT,
  );
});
