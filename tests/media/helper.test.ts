// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// web:setup --media (media plan N-023 to N-029): checks N-090 and N-094 to N-100. Fixture photos
// are made here with sharp and exiftool; the bucket is a map in memory, and media.yaml and the
// album are copies in a temporary folder.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, test } from "vitest";
import { parse, parseDocument, type YAMLMap, type YAMLSeq } from "yaml";
import {
  DEFAULT_LICENCE,
  gaps,
  makePoster,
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
  zoneAt,
  zoneOffset,
  type Photo,
} from "../../.config/mise/tasks/web/lib/media";
import type { Storage } from "../../.config/mise/tasks/web/lib/storage";
import { mediaSchema, TAG_GROUPS as SITE_TAG_GROUPS } from "../../src/lib/content/schema";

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
    delete: async (key) => {
      objects.delete(key);
    },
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
  /** Lightroom keywords, as lr:hierarchicalSubject paths. */
  readonly keywords?: readonly string[];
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
  for (const k of f.keywords ?? []) args.push(`-XMP-lr:HierarchicalSubject+=${k}`);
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
    licence: DEFAULT_LICENCE,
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
    putEntry(doc, { ...entry, kind: "films", key: "studio/antarctica/film", widths: undefined });
    expect(mediaSchema.parse(parse(doc.toString())).films).toEqual([
      expect.objectContaining({ key: "studio/antarctica/film", version: "3fa9c2e1" }),
    ]);
  });
});

/** A fake sha256 made of one character. */
const sha = (c: string): string => c.repeat(64);

describe("tags from Lightroom keywords (photo tags N-091, N-092)", () => {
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
      'subject tag "seal" is not in content/labels.yaml: add it, or fix the keyword',
    ]);
  });
});

describe("the sync plan (N-028)", () => {
  const doc = (): ReturnType<typeof parseDocument> =>
    parseDocument(`images:
  - { key: studio/a/01, width: 1, height: 1, widths: [480], placeholder: true }
  - { key: studio/a/02, width: 1, height: 1, widths: [480], version: aaaaaaaa, source: { name: A.jpg, sha256: ${sha("a")} }, alt: A, licence: L }
  - { key: studio/a/03, width: 1, height: 1, widths: [480], version: bbbbbbbb, source: { name: B.jpg, sha256: ${sha("b")} }, alt: B, licence: L }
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
): { media: string; studioDir: string; albumFile: string; labelsYaml: string } => {
  const root = mkdtempSync(join(tmpdir(), "content-"));
  const studioDir = join(root, "studio");
  mkdirSync(studioDir);
  const media = join(root, "media.yaml");
  // The album as it was before any upload: every one of its entries a placeholder.
  const doc = parseDocument(readFileSync("content/media.yaml", "utf8"));
  const images = doc.get("images") as YAMLSeq<YAMLMap>;
  for (const it of images.items.filter((i) =>
    String(i.get("key")).startsWith(`studio/${album}/`),
  )) {
    for (const k of ["version", "source", "alt", "credit", "licence", "tags"]) it.delete(k);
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
    copyFileSync(`content/studio/${album}.yaml`, albumFile);
  } catch {
    writeFileSync(albumFile, "photos: []\n");
  }
  return { media, studioDir, albumFile, labelsYaml };
};
const entries = (media: string): ReturnType<typeof mediaSchema.parse>["images"] =>
  mediaSchema.parse(parse(readFileSync(media, "utf8"))).images;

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

  describe("syncing a folder with its album (N-090, N-094, N-097 to N-099)", () => {
    let folder: string;
    let alts: string;
    let box: ReturnType<typeof sandbox>;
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
        ...more,
      });
    beforeAll(async () => {
      // The folder is named for the album, so no --album is needed.
      folder = join(mkdtempSync(join(tmpdir(), "pictures-")), "antarctica");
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
      alts = join(folder, "..", "alts.yaml");
      writeFileSync(alts, "DSC_0001.jpg: Ice\nDSC_0002.jpg: A ship\nDSC_0003.jpg: Penguins\n");
      box = sandbox("antarctica");
    });

    test("a first run checks, repairs to a sidecar, sizes, uploads and records every photo", async () => {
      const original = readFileSync(join(folder, "DSC_0002.jpg"));
      const result = await sync();
      // The one repair is listed and written beside the original, which is untouched.
      expect(result.repairs).toEqual([
        expect.objectContaining({ field: "location", file: join(folder, "DSC_0002.jpg") }),
      ]);
      expect(lines.some((l) => /^repair +DSC_0002\.jpg +location/.test(l))).toBe(true);
      expect(readFileSync(join(folder, "DSC_0002.jpg"))).toEqual(original);
      expect(
        exif(["-s3", "-n", "-GPSLatitude", sidecarOf(join(folder, "DSC_0002.jpg"))]).trim(),
      ).toBe("-64.805");
      // The photos fill the album's placeholders in its order, each a folder of four sizes.
      const images = entries(box.media);
      const one = images.find((i) => i.source?.name === "DSC_0002.jpg");
      expect(one).toEqual(
        expect.objectContaining({
          key: "studio/antarctica/02",
          width: 2600,
          widths: [480, 960, 1600, 2400],
          version: one?.source?.sha256.slice(0, 8),
          alt: "A ship",
          licence: "CC BY-NC 4.0",
        }),
      );
      expect(one?.placeholder).toBeUndefined();
      expect([...bucket.objects.keys()].toSorted()).toEqual(
        images
          .filter((i) => i.version)
          .flatMap((i) => [480, 960, 1600, 2400].map((w) => `${i.key}/${w}-${i.version}.webp`))
          .toSorted(),
      );
      expect(bucket.objects.size).toBe(12);
      expect(readFileSync(box.albumFile, "utf8")).toContain("  - studio/antarctica/06");

      // Every size keeps the camera, lens, time with offset and place (N-094), repairs included.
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

    test("a second run uploads nothing (N-097)", async () => {
      const result = await sync();
      expect(result.uploaded).toEqual([]);
      expect(result.steps.every((s) => s.do === "skip")).toBe(true);
      expect(lines.at(-1)).toMatch(/Nothing to do/);
    });

    test("a re-exported photo is replaced under a new version, and its old files go (N-098)", async () => {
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
      expect(after?.source?.sha256).not.toBe(before?.source?.sha256);
      expect(after).toEqual(expect.objectContaining({ width: 2000, alt: "Penguins" }));
      expect(
        [...bucket.objects.keys()].filter((k) => k.includes(before?.version as string)),
      ).toEqual([]);
      expect(result.deleted).toHaveLength(4);
      // 2000 px wide now, so three sizes: nothing is made wider than the original.
      expect(bucket.objects.size).toBe(11);
    });

    test("a size missing from the bucket is uploaded again (N-099)", async () => {
      const one = entries(box.media).find((i) => i.source?.name === "DSC_0001.jpg");
      const lost = `${one?.key}/960-${one?.version}.webp`;
      bucket.objects.delete(lost);
      const result = await sync();
      expect(result.uploaded).toEqual([lost]);
    });

    test("a photo gone from the folder is listed and left, and --prune removes it", async () => {
      rmSync(join(folder, "DSC_0001.jpg"));
      const gone = entries(box.media).find((i) => i.source?.name === "DSC_0001.jpg");
      const kept = await sync();
      expect(kept.deleted).toEqual([]);
      expect(lines.some((l) => l.startsWith("gone") && l.includes("--prune"))).toBe(true);
      const pruned = await sync({ prune: true });
      expect(pruned.deleted).toHaveLength(4);
      expect(entries(box.media).some((i) => i.key === gone?.key)).toBe(false);
      expect(readFileSync(box.albumFile, "utf8")).not.toContain(`- ${gone?.key}\n`);
      // Its number is retired (N-062), so the next new photo skips it.
      expect(parse(readFileSync(box.albumFile, "utf8")).retired).toEqual([
        Number(gone?.key.slice(-2)),
      ]);
    });

    test("a retired number is never given out again (N-062)", () => {
      const doc = parseDocument(readFileSync(box.media, "utf8"));
      const steps = plan(
        "antarctica",
        { films: [], photos: ["/f/NEW.jpg"] },
        doc,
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

  test("keywords become tags, an unknown one stops the run, and --tags-only uploads nothing (photo tags N-091, N-092, N-094)", async () => {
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
    expect(retagged.deleted).toEqual([]);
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
