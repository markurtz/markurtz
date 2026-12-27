// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Client galleries through a sync, into a local private bucket (MANAGE_CLIENT_DIR), with fixture
// photos made here.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import sharp from "sharp";
import { entryFiles, keys, ZIPS, type Gallery, type Photo } from "@markurtz/media-contract/gallery";
import { localStorage } from "../../../src/storage.ts";
import {
  defaultYaml,
  cleanHosted,
  galleryDiff,
  galleryOf,
  idOf,
  partsOf,
  photoId,
  pinsOf,
  planGallery,
  readYaml,
  removePhotos,
  type GalleryPlan,
  makeDownload,
  plainProblem,
  sendPhoto,
  sendZip,
  zipBytes,
  zipFiles,
  zipStale,
  wallTime,
  type Shot,
  type ShotTags,
  galleryKeeps,
  galleryWithout,
  keptFile,
  sendGallery,
  sentFile,
} from "../../../src/sync/gallery.ts";
import { readGalleryPage } from "@markurtz/content/checks";
import { localDay } from "../../../src/shared/words.ts";
import { clientFromEnv } from "../../../src/shared/client.ts";
import type { Upload } from "../../../src/sync/record.ts";
import {
  ADOBE_RGB,
  exif,
  hdrPhoto,
  other,
  photo,
  profiled,
  scratch,
  tag,
  tagsOf,
  video,
} from "../../helpers/media.ts";
import { profileName } from "../../../src/sync/make/color.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import { noFacts } from "../../../src/meta/facts.ts";
import { CLIENT_USAGE, cleanFilm, type Source } from "../../../src/sync/make/clean.ts";
import { siteCopy } from "../../helpers/site.ts";
import { previewed, refused, syncNow, tick, tickAll } from "../../helpers/sync.ts";
import { readTicked, tickedDir } from "../../../src/sync/ticked.ts";
import { InputError } from "../../../src/shared/job.ts";
import { planSync, sendSync } from "../../../src/sync/send.ts";
import { removeFiles } from "../../../src/sync/remove.ts";

const SHARE_EDGE = 2048;

let bucket = "";

const G = "studio/clients/lee-party";
/** The gallery's run notes on the host. */
const runNotes = (): unknown[] =>
  JSON.parse(readFileSync(join(bucket, "galleries/lee-party/runs.json"), "utf8")) as unknown[];

const galleryJson = (id = "lee-party"): Gallery =>
  JSON.parse(readFileSync(join(bucket, keys.gallery(id)), "utf8")) as Gallery;
const has = (key: string): boolean => existsSync(join(bucket, key));

const at = (when: string) => ({ "ExifIFD:DateTimeOriginal": when });

/** A folder of three party photos. */
const party = async (): Promise<string> => {
  const d = join(scratch(), "Lee party");
  mkdirSync(d);
  await photo(d, "p1.jpg", at("2026:06:14 18:00:00"), { color: "#111111" });
  await photo(d, "p2.jpg", at("2026:06:14 19:00:00"), { color: "#222222", width: 32, height: 48 });
  await photo(d, "p3.jpg", at("2026:06:14 20:00:00"), { color: "#333333" });
  return d;
};

beforeEach(() => {
  bucket = scratch();
  vi.stubEnv("MANAGE_SITE", siteCopy());
  vi.stubEnv("MANAGE_DRIVER", "");
  vi.stubEnv("MANAGE_CLIENT_DIR", bucket);
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const shot = (file: string, taken: string, before?: Photo, tags?: ShotTags): Shot => ({
  file,
  taken,
  fp: file,
  w: 60,
  h: 40,
  tags,
  before,
});

/** A photo for partsOf, with its Scene keywords if any. */
const scened = (file: string, scene?: string[]) => ({
  file,
  tags: scene ? { scene } : undefined,
});

/** A folder file, as the diff sees it. */
const upload = (name: string, fingerprint: string) => ({ name, fingerprint }) as Upload;
/** The tests' exiftool, for the downloads' facts. */
const tool = new ExifTool();
afterAll(() => tool.close());
/** A film's first frame, as pixels. */
const frames = (f: string): Promise<Buffer> =>
  sharp(
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      f,
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-c:v",
      "png",
      "-",
    ]),
  )
    .raw()
    .toBuffer();
/** A gallery photo, with or without its fingerprint. */
const pic = (file: string, fp?: string): Photo => ({
  id: file,
  taken: "",
  w: 1,
  h: 1,
  part: "x",
  delivery: "1",
  file,
  ...(fp ? { fp } : {}),
  clean: true,
});

/** A shot taken in a town, with its country code when its file gives one. */
const inTown = (where: string, code?: string) =>
  ({ file: "x", taken: "t", w: 1, h: 1, tags: { where }, ...(code && { code }) }) as never;

describe("the gallery's parts", { tags: ["smoke"] }, () => {
  test("ids, ranges and times", () => {
    expect(idOf("  Alex & Sam!  ")).toBe("alex-sam");
    expect(photoId("DSC 01.JPG", new Set(["dsc-01"]))).toBe("dsc-01-2");
    expect(photoId("!!!.jpg", new Set())).toBe("photo");
    // A suffix never takes an id past the Worker's 64 characters.
    const long = "a".repeat(70);
    const second = photoId(`${long}.jpg`, new Set(["a".repeat(64)]));
    expect(second).toBe(`${"a".repeat(62)}-2`);
    expect(photoId(`${"a".repeat(62)}-x.jpg`, new Set([`${"a".repeat(62)}-x`]))).toBe(
      `${"a".repeat(62)}-2`,
    );
    expect(wallTime("2026-06-14 18:00:00.25")).toBe("2026-06-14T18:00:00");
  });

  test("a folder with no gallery.yaml is named after itself, dated by its first photo", () => {
    expect(
      defaultYaml("/x/2026-06 Lee party", [
        shot("b", "2026-06-15T10:00:00"),
        shot("a", "2026-06-14T09:00:00"),
      ]),
    ).toEqual({ title: "Lee party", date: "2026-06-14" });
    expect(defaultYaml("/x/2026-06", [shot("a", "2026-06-14T09:00:00")]).title).toBe("2026-06");
  });

  test("gallery.yaml is checked", () => {
    const d = scratch();
    expect(readYaml(d)).toBeUndefined();
    writeFileSync(join(d, "gallery.yaml"), "cover: a.jpg\n");
    expect(readYaml(d)).toEqual({ cover: "a.jpg" });
    // Parts and tags come from the photos' keywords now.
    writeFileSync(join(d, "gallery.yaml"), "title: Lee\ndate: 2026-06-14\nparts: []\n");
    expect(() => readYaml(d)).toThrow(/parts/);
    writeFileSync(join(d, "gallery.yaml"), "- not a gallery\n");
    expect(() => readYaml(d)).toThrow(/the file/);
    expect(() => readYaml(d)).toThrow(InputError);
    writeFileSync(join(d, "gallery.yaml"), "title: [unclosed\n");
    expect(() => readYaml(d)).toThrow(InputError);
    writeFileSync(join(d, "gallery.yaml"), "rest: hidden\n");
    expect(readYaml(d)).toEqual({ rest: "hidden" });
    writeFileSync(join(d, "gallery.yaml"), "rest: shown\n");
    expect(() => readYaml(d)).toThrow(/rest/);
  });

  test("parts are top-level Scenes in capture order; a photo with none stays put", () => {
    expect(
      partsOf(
        [
          scened("a"),
          scened("b", ["Ceremony|Vows"]),
          scened("c"),
          scened("d", ["Reception|First dance", "Ceremony"]),
          scened("e", ["Reception", "Ceremony"]),
          scened("f", ["Toasts", "Ceremony"]),
          scened("g", ["Ceremony|Recessional"]),
        ],
        "Lee",
      ),
    ).toEqual({
      titles: ["Lee", "Ceremony", "Reception", "Ceremony"],
      partOf: new Map([
        ["a", 0],
        ["b", 1],
        ["c", 1],
        // The most specific Scene wins; on a tie the part stays, else the first by name.
        ["d", 2],
        ["e", 2],
        ["f", 3],
        // The day comes back to a Scene: a part of its own.
        ["g", 3],
      ]),
    });
    expect(partsOf([scened("a", ["B", "A"])], "Lee").titles).toEqual(["A"]);
  });

  test("parts, tags, deliveries and the cover", () => {
    const yaml = { title: "Lee", place: "Garden", date: "2026-06-14", cover: "b" };
    const before: Photo = {
      id: "old-a",
      taken: "",
      w: 1,
      h: 1,
      part: "day",
      delivery: "1",
      file: "a",
    };
    const g = galleryOf(
      "lee",
      yaml,
      [
        shot("c", "2026-06-14T20:00:00", undefined, {
          scene: ["Night|Fire"],
          who: ["Lee family|Lee"],
          where: "Porch",
        }),
        shot("a", "2026-06-14T18:00:00", before, { scene: ["Day"], where: "Lawn" }),
        shot("b", "2026-06-14T19:00:00", undefined, { what: ["Cake"], who: [] }),
      ],
      {
        id: "lee",
        title: "",
        date: "",
        cover: "old-a",
        parts: [],
        deliveries: [{ id: "1", date: "2026-06-01" }],
        photos: [before],
      },
      "2026-06-20",
    );
    expect(
      g.photos.map((p) => [p.id, p.part, p.delivery, p.where, p.who, p.what, p.scene]),
    ).toEqual([
      ["old-a", "day", "1", "Lawn", undefined, undefined, ["Day"]],
      ["b", "day", "2", undefined, undefined, ["Cake"], undefined],
      ["c", "night", "2", "Porch", ["Lee family|Lee"], undefined, ["Night|Fire"]],
    ]);
    expect(g).toMatchObject({
      place: "Garden",
      cover: "b",
      deliveries: [{ id: "1" }, { id: "2", date: "2026-06-20" }],
    });
    expect(g.parts).toEqual([
      { id: "day", title: "Day" },
      { id: "night", title: "Night" },
    ]);
    const shots = [shot("a", "2026-06-14T18:00:00"), shot("c", "2026-06-14T20:00:00")];
    expect(() => galleryOf("lee", { ...yaml, cover: "q" }, shots, undefined, "")).toThrow(
      /cover q/,
    );
    const plain = galleryOf("lee", { title: "t", date: "2026-06-14" }, shots, undefined, "d");
    expect(plain).toMatchObject({ cover: "a", parts: [{ id: "t", title: "t" }] });
    // The entry says how its Share download was made, so a later sync can tell.
    const hdr = {
      ...shot("a", "2026-06-14T18:00:00"),
      hdr: true as const,
      shareHdr: true as const,
    };
    const made = galleryOf("lee", { title: "t", date: "2026-06-14" }, [hdr], undefined, "d");
    expect(made.photos[0]).toMatchObject({ hdr: true, shareHdr: true });
    expect(plain.photos[0]).not.toHaveProperty("shareHdr");
    const back = galleryOf(
      "lee",
      { title: "t", date: "2026-06-14" },
      [
        shot("a", "2026-06-14T18:00:00", undefined, { scene: ["Dancing"] }),
        shot("b", "2026-06-14T19:00:00", undefined, { scene: ["Cake"] }),
        shot("c", "2026-06-14T20:00:00", undefined, { scene: ["Dancing"] }),
      ],
      undefined,
      "d",
    );
    expect(back.parts.map((p) => p.id)).toEqual(["dancing", "cake", "dancing-2"]);
    expect(back.photos.map((p) => p.part)).toEqual(["dancing", "cake", "dancing-2"]);
    // A part keeps its id while its title stays; a new one never takes an id a part had.
    const kept = galleryOf(
      "lee",
      { title: "t", date: "2026-06-14" },
      [
        shot("b", "2026-06-14T19:00:00", undefined, { scene: ["Cake"] }),
        shot("c", "2026-06-14T20:00:00", undefined, { scene: ["Dancing"] }),
      ],
      {
        ...back,
        parts: [
          { id: "sweet", title: "Cake" },
          { id: "cake", title: "Toasts" },
        ],
      },
      "d",
    );
    expect(kept.parts).toEqual([
      { id: "sweet", title: "Cake" },
      { id: "dancing", title: "Dancing" },
    ]);
    const gone = galleryOf(
      "lee",
      { title: "t", date: "2026-06-14" },
      [shot("b", "2026-06-14T19:00:00", undefined, { scene: ["Cake"] })],
      { ...back, parts: [{ id: "cake", title: "Toasts" }] },
      "d",
    );
    expect(gone.parts).toEqual([{ id: "cake-2", title: "Cake" }]);
  });

  test("each file's outcome", () => {
    const prev = {
      id: "g",
      photos: [
        pic("same", "1"),
        pic("old", "2"),
        pic("edit", "3"),
        pic("legacy"),
        pic("broken", "5"),
        pic("gone", "6"),
      ],
    } as unknown as Gallery;
    const hosted = new Set(
      ["same", "old", "edit", "legacy", "gone"].flatMap((id) => [
        keys.original("g", id),
        keys.size("g", "thumb", id),
        keys.size("g", "web", id),
        keys.size("g", "crop", id),
        keys.share("g", id),
        keys.screen("g", id),
      ]),
    );
    const steps = galleryDiff(
      [
        upload("same", "1"),
        upload("new-name", "2"),
        upload("edit", "9"),
        upload("legacy", "4"),
        upload("broken", "5"),
        upload("fresh", "7"),
        upload("twin", "1"),
      ],
      prev,
      hosted,
    );
    expect(steps.map((s) => [s.upload?.name ?? s.before?.file, s.outcome])).toEqual([
      ["same", "same"],
      ["new-name", "renamed"],
      ["edit", "re-edited"],
      ["legacy", "re-edited"],
      ["broken", "repaired"],
      ["fresh", "new"],
      ["twin", "new"],
      ["gone", "missing"],
    ]);
    expect(galleryDiff([upload("a", "1")], undefined, new Set())).toEqual([
      { outcome: "new", upload: expect.anything() },
    ]);
  });

  test("two files with the same pixels keep their own photos, and an old name goes to no new photo", () => {
    const prev = {
      id: "g",
      photos: [pic("a", "1"), pic("b", "1"), pic("c", "3")],
    } as unknown as Gallery;
    const hosted = new Set(
      ["a", "b", "c"].flatMap((id) => [
        keys.original("g", id),
        keys.size("g", "thumb", id),
        keys.size("g", "web", id),
        keys.size("g", "crop", id),
        keys.share("g", id),
        keys.screen("g", id),
      ]),
    );
    const steps = galleryDiff(
      [upload("a", "1"), upload("b", "1"), upload("d", "3"), upload("c", "4")],
      prev,
      hosted,
    );
    expect(steps.map((s) => [s.upload?.name, s.outcome, s.before?.id])).toEqual([
      ["a", "same", "a"],
      ["b", "same", "b"],
      ["d", "renamed", "c"],
      ["c", "new", undefined],
    ]);
    // Forced, the same and renamed photos go up again, each keeping its id.
    const forced = galleryDiff(
      [upload("a", "1"), upload("b", "1"), upload("d", "3"), upload("c", "4")],
      prev,
      hosted,
      true,
    );
    expect(forced.map((s) => [s.upload?.name, s.outcome, s.before?.id])).toEqual([
      ["a", "repaired", "a"],
      ["b", "repaired", "b"],
      ["d", "repaired", "c"],
      ["c", "new", undefined],
    ]);
  });

  test("an HDR photo gets an HDR viewer copy; one sent before it had one is made again", async () => {
    const d = scratch();
    const storage = localStorage(scratch());
    const hdr = await hdrPhoto(d, "hdr.jpg", {}, 2600);
    const sent = await sendPhoto(tool, storage, "g", "hdr", {
      file: hdr,
      kind: "image",
      hdr: true,
      facts: noFacts(),
    });
    expect(sent).toEqual({
      w: 2600,
      h: 1463,
      hdr: true,
      shareHdr: true,
      print: undefined,
      clean: true,
    });
    // Its Share download keeps the gain map too.
    const share = await sharp((await storage.bytes(keys.share("g", "hdr"))) as Buffer).metadata();
    expect([share.width, share.gainMap !== undefined]).toEqual([2048, true]);
    // Its grid size has an HDR copy, small as the grid's WebP.
    const thumb = await sharp(
      (await storage.bytes(keys.hdrThumb("g", "hdr"))) as Buffer,
    ).metadata();
    expect([thumb.format, thumb.width, thumb.gainMap !== undefined]).toEqual(["jpeg", 640, true]);
    const copy = await storage.bytes(keys.hdr("g", "hdr"));
    const m = await sharp(copy as Buffer).metadata();
    expect([m.format, m.width, m.gainMap !== undefined]).toEqual(["jpeg", 2048, true]);
    // Its original, cleared of all but the site's facts, keeps its gain map.
    const original = await storage.bytes(keys.original("g", "hdr"));
    expect((await sharp(original as Buffer).metadata()).gainMap).toBeDefined();
    const sdr = await photo(d, "sdr.jpg");
    expect(
      await sendPhoto(tool, storage, "g", "sdr", { file: sdr, kind: "image", facts: noFacts() }),
    ).toEqual({
      w: 48,
      h: 32,
      hdr: undefined,
      shareHdr: undefined,
      print: undefined,
      clean: true,
    });
    expect(await storage.has(keys.hdr("g", "sdr"))).toBe(false);
    expect(await storage.has(keys.hdrThumb("g", "sdr"))).toBe(false);
    // The HDR copy is one of the photo's files, so a gallery missing it is repaired.
    expect(entryFiles("g", { ...pic("a", "1"), hdr: true })).toContain(keys.hdr("g", "a"));
    expect(entryFiles("g", { ...pic("a", "1"), hdr: true })).toContain(keys.hdrThumb("g", "a"));
    const prev = {
      id: "g",
      photos: [pic("a", "1"), { ...pic("b", "2"), hdr: true, shareHdr: true }],
    } as unknown as Gallery;
    const hosted = new Set(prev.photos.flatMap((p) => entryFiles("g", p)));
    const steps = galleryDiff(
      [
        { ...upload("a", "1"), hdr: true },
        { ...upload("b", "2"), hdr: true },
      ],
      prev,
      hosted,
    );
    expect(steps.map((s) => s.outcome)).toEqual(["repaired", "same"]);
    // Exported again without HDR, the same pixels are made again as SDR.
    expect(galleryDiff([upload("b", "2")], prev, hosted)[0]?.outcome).toBe("repaired");
  });

  // A full-size picture, a TIFF and seven exiftool writes: slower than most on a busy machine.
  test(
    "a photo's downloads: small and full-size sRGB JPEGs with its facts, and its print file",
    { timeout: 30_000 },
    async () => {
      const d = scratch();
      const host = scratch();
      const storage = localStorage(host);
      const file = await profiled(d, "a.jpg", ADOBE_RGB, { width: 3000, height: 2000 });
      const print = await profiled(d, "a.tif", ADOBE_RGB);
      for (const f of [file, print])
        execFileSync("exiftool", [
          "-q",
          "-overwrite_original",
          "-IFD0:Make=Canon",
          "-IFD0:Model=EOS R8",
          "-ExifIFD:LensModel=RF50mm F1.8 STM",
          "-ExifIFD:SerialNumber=0123456789",
          "-ExifIFD:LensSerialNumber=9876",
          "-XMP-aux:SerialNumber=0123456789",
          "-GPS:GPSLatitude=40.7",
          "-GPS:GPSLatitudeRef=N",
          "-XMP-exif:GPSLongitude=74 W",
          "-XMP-iptcCore:Location=12 Main St",
          "-XMP-photoshop:City=Old name",
          "-XMP-dc:Subject=private",
          "-IFD0:HostComputer=Mark's Mac",
          "-IFD0:ImageDescription=Kitchen notes",
          "-IFD0:XPComment=Note to self",
          f,
        ]);
      const facts = {
        ...noFacts(),
        taken: "2026-06-14 15:00:00",
        town: "Boston",
        state: "Massachusetts",
        country: "United States",
        title: "Vows",
        who: ["Smith family|Ana"],
      };
      const sent = await sendPhoto(tool, storage, "g", "a", { file, kind: "image", print, facts });
      expect(sent.print).toEqual({ file: "a.tif", bytes: statSync(print).size });
      const share = join(host, keys.share("g", "a"));
      const screen = join(host, keys.screen("g", "a"));
      const sizes = await Promise.all([share, screen].map((f) => sharp(f).metadata()));
      expect(sizes.map((m) => [m.format, m.width, m.isProgressive])).toEqual([
        ["jpeg", SHARE_EDGE, false],
        ["jpeg", 3000, false],
      ]);
      for (const m of sizes) expect(profileName(m.icc as Buffer)).toBe("sRGB");
      // Every file that downloads says what the site shows, and no GPS, serial or street.
      const original = join(host, keys.original("g", "a"));
      const hostedPrint = join(host, keys.print("g", "a"));
      for (const f of [share, screen, original, hostedPrint]) {
        const said = JSON.stringify(tagsOf(f, "-all:all"));
        for (const gone of [
          "GPS",
          "Serial",
          "Main St",
          "Old name",
          "private",
          "Mac",
          "Kitchen",
          "Note to",
        ])
          expect(said).not.toContain(gone);
        expect(
          tagsOf(
            f,
            "-IFD0:Make",
            "-ExifIFD:LensModel",
            "-ExifIFD:DateTimeOriginal",
            "-XMP-photoshop:City",
            "-XMP-photoshop:Country",
            "-XMP-dc:Title",
            "-XMP-dc:Subject",
          ),
        ).toMatchObject({
          "IFD0:Make": "Canon",
          "ExifIFD:LensModel": "RF50mm F1.8 STM",
          "ExifIFD:DateTimeOriginal": "2026:06:14 15:00:00",
          "XMP-photoshop:City": "Boston",
          "XMP-photoshop:Country": "United States",
          "XMP-dc:Title": "Vows",
          "XMP-dc:Subject": "Ana",
        });
        expect(
          tagsOf(
            f,
            "-XMP-xmpRights:UsageTerms",
            "-XMP-xmpRights:WebStatement",
            "-XMP-xmpRights:Marked",
          ),
        ).toMatchObject({
          "XMP-xmpRights:UsageTerms": CLIENT_USAGE,
          "XMP-xmpRights:WebStatement": "https://markurtz.com/studio/clients/terms/",
          "XMP-xmpRights:Marked": true,
        });
      }
      // The original and the print file keep their pixels and profile.
      expect(profileName((await sharp(hostedPrint).metadata()).icc as Buffer)).toBe(
        profileName((await sharp(print).metadata()).icc as Buffer),
      );
      expect(await sharp(hostedPrint).raw().toBuffer()).toEqual(
        await sharp(print).raw().toBuffer(),
      );
      expect(await sharp(original).raw().toBuffer()).toEqual(await sharp(file).raw().toBuffer());
      // The viewer size keeps P3 at most, the share crop is sRGB.
      const web = await sharp(join(host, keys.size("g", "web", "a"))).metadata();
      expect(profileName(web.icc as Buffer)).toMatch(/P3|sP3C/);
      const crop = await sharp(join(host, keys.size("g", "crop", "a"))).metadata();
      expect(profileName(crop.icc as Buffer)).toBe("sRGB");
      // A print file that came, went or changed makes the photo again.
      const before = { ...pic("a", "1"), print: { file: "a.tif", bytes: statSync(print).size } };
      const prev = { id: "g", photos: [before] } as unknown as Gallery;
      const hosted = new Set(entryFiles("g", before));
      const printed = { ...upload("a", "1"), kind: "image" as const, print };
      expect(galleryDiff([printed], prev, hosted)[0]?.outcome).toBe("same");
      expect(galleryDiff([upload("a", "1")], prev, hosted)[0]?.outcome).toBe("repaired");
      writeFileSync(print, "re-exported");
      expect(galleryDiff([printed], prev, hosted)[0]?.outcome).toBe("repaired");
    },
  );

  test("an HDR photo's Share and full-size downloads both keep its gain map", async () => {
    const d = scratch();
    const file = await hdrPhoto(d, "h.jpg", {}, 2600);
    const u = { file, kind: "image" as const, facts: noFacts() };
    await makeDownload(tool, u, join(d, "screen.jpg"), { hdr: true });
    await makeDownload(tool, u, join(d, "share.jpg"), { edge: SHARE_EDGE, hdr: true });
    expect((await sharp(join(d, "screen.jpg")).metadata()).gainMap).toBeDefined();
    const share = await sharp(join(d, "share.jpg")).metadata();
    expect(share.gainMap).toBeDefined();
    expect(Math.max(share.width, share.height)).toBe(SHARE_EDGE);
    // An exiftool that drops the gain map is caught.
    const strip = {
      run: async (args: readonly string[]) => {
        execFileSync("exiftool", [
          "-q",
          "-q",
          "-overwrite_original",
          "-trailer:all=",
          args.at(-1) as string,
        ]);
        return { out: "", err: "" };
      },
      json: async () => [],
    } as unknown as ExifTool;
    await expect(makeDownload(strip, u, join(d, "lost.jpg"), { hdr: true })).rejects.toThrow(
      `the full-size download of ${file} lost its gain map`,
    );
    await expect(
      makeDownload(strip, u, join(d, "lost-share.jpg"), { edge: SHARE_EDGE, hdr: true }),
    ).rejects.toThrow(`the Share download of ${file} lost its gain map`);
  });

  test("a film goes up in a new container: its streams as they are, no GPS or serial", async () => {
    const d = scratch();
    const film = video(d, "clip.mov", {
      "Keys:GPSCoordinates": "40.7, -74.0",
      "UserData:GPSCoordinates": "40.7, -74.0",
      "XMP-aux:SerialNumber": "0123456789",
    });
    const out = join(d, "clean.mov");
    const u = {
      file: film,
      kind: "video" as const,
      facts: { ...noFacts(), town: "Boston", what: ["Toast"] },
      info: { make: "Apple", model: "iPhone 17 Pro" },
    } as unknown as Source;
    await cleanFilm(tool, u, out);
    const said = JSON.stringify(tagsOf(out, "-all:all"));
    expect(said).not.toMatch(/GPS|Serial/);
    expect(tagsOf(out, "-XMP-tiff:Model", "-XMP-photoshop:City", "-XMP-dc:Subject")).toMatchObject({
      "XMP-tiff:Model": "iPhone 17 Pro",
      "XMP-photoshop:City": "Boston",
      "XMP-dc:Subject": "Toast",
    });
    expect(await frames(out)).toEqual(await frames(film));
  });

  test("a photo sent with its GPS and camera serial is sent again, and its zip made again", () => {
    const { clean: _, ...sent } = pic("a", "1");
    const prev = { id: "g", photos: [sent] } as unknown as Gallery;
    const hosted = new Set(entryFiles("g", sent));
    expect(galleryDiff([upload("a", "1")], prev, hosted)[0]?.outcome).toBe("repaired");
    for (const zip of ZIPS) {
      expect(zipStale("g", sent, {}, hosted, zip)).toBe(true);
      const film = { ...sent, film: { copies: [1080 as const], duration: "0:10" } };
      expect(zipStale("g", film, {}, new Set(), zip)).toBe(true);
    }
  });

  test("a repair makes a zip again when the photo's download in it changes", () => {
    const before = pic("a", "1");
    const hosted = new Set(entryFiles("g", before));
    for (const zip of ZIPS) {
      expect(zipStale("g", before, {}, hosted, zip)).toBe(false);
      // Sent before photos had downloads, or its HDR came or went.
      expect(zipStale("g", before, {}, new Set([keys.original("g", "a")]), zip)).toBe(true);
      expect(zipStale("g", before, { hdr: true }, hosted, zip)).toBe(true);
      // A film's zip file is its original, which a repair doesn't change.
      const film = { ...before, film: { copies: [1080 as const], duration: "0:10" } };
      expect(zipStale("g", film, {}, new Set(), zip)).toBe(false);
    }
    // An HDR photo whose Share download dropped its gain map: only the Share zip is made again.
    const hdr = { ...before, hdr: true as const };
    const hdrHosted = new Set(entryFiles("g", hdr));
    expect(zipStale("g", hdr, { hdr: true }, hdrHosted, "share")).toBe(true);
    expect(zipStale("g", hdr, { hdr: true }, hdrHosted, "screen")).toBe(false);
    const kept = { ...hdr, shareHdr: true as const };
    expect(zipStale("g", kept, { hdr: true }, hdrHosted, "share")).toBe(false);
  });

  test("an HDR photo whose Share download was made without its gain map is sent again", () => {
    const old = { ...pic("a", "1"), hdr: true as const };
    const hosted = new Set(entryFiles("g", old));
    const hdr = { ...upload("a", "1"), hdr: true as const };
    const diff = (p: Photo) =>
      galleryDiff([hdr], { id: "g", photos: [p] } as unknown as Gallery, hosted);
    expect(diff(old)[0]?.outcome).toBe("repaired");
    expect(diff({ ...old, shareHdr: true })[0]?.outcome).toBe("same");
  });

  test("the Screen zip holds each photo's full-size JPEG and each film as it is, by name", async () => {
    const d = scratch();
    const a = await photo(d, "a.jpg");
    const b = await photo(d, "a.png");
    const out = scratch();
    const film = video(d, "clip.mov");
    const facts = noFacts();
    const files = await zipFiles(
      tool,
      [
        { file: a, name: "a.jpg", kind: "image", facts },
        { file: b, name: "a.png", kind: "image", facts },
        { file: film, name: "clip.mov", kind: "video", facts },
      ],
      out,
      "screen",
    );
    expect(files).toEqual([join(out, "a.jpg"), join(out, "a.png.jpg"), join(out, "clip.mov")]);
    expect((await sharp(files[1] as string).metadata()).format).toBe("jpeg");
  });

  test("the Share zip holds each photo's Share JPEG, an HDR one with its gain map, and each film", async () => {
    const d = scratch();
    const a = await hdrPhoto(d, "a.jpg", {}, 2600);
    const b = await photo(d, "a.png");
    const out = scratch();
    const film = video(d, "clip.mov");
    const facts = noFacts();
    const files = await zipFiles(
      tool,
      [
        { file: a, name: "a.jpg", kind: "image", hdr: true, facts },
        { file: b, name: "a.png", kind: "image", facts },
        { file: film, name: "clip.mov", kind: "video", facts },
      ],
      out,
      "share",
    );
    expect(files).toEqual([
      join(out, "a-2048.jpg"),
      join(out, "a.png-2048.jpg"),
      join(out, "clip.mov"),
    ]);
    const hdr = await sharp(files[0] as string).metadata();
    expect([hdr.gainMap !== undefined, Math.max(hdr.width, hdr.height)]).toEqual([
      true,
      SHARE_EDGE,
    ]);
    // No print file ever goes in a zip.
    expect(files.some((f) => f.endsWith(".tif"))).toBe(false);
  });

  test("a zip takes the downloads a send kept, then the host's, and makes none of them again", async () => {
    const kept = scratch();
    const out = scratch();
    const storage = localStorage(scratch());
    const facts = noFacts();
    // None of the folder's files is there to make a download from.
    const uploads = ["a.jpg", "b.jpg", "clip.mov", "hosted.mov"].map((name) => ({
      file: join(kept, "gone", name),
      name,
      kind: name.endsWith(".mov") ? ("video" as const) : ("image" as const),
      facts,
    }));
    writeFileSync(keptFile(kept, "p1", "screen"), "kept screen");
    writeFileSync(keptFile(kept, "p3", "film"), "kept film");
    await storage.put(
      keys.screen("g", "p2"),
      new TextEncoder().encode("hosted screen"),
      "image/jpeg",
    );
    await storage.put(
      keys.original("g", "p4"),
      new TextEncoder().encode("hosted film"),
      "video/mp4",
    );
    // A name already there is written over.
    writeFileSync(join(out, "clip.mov"), "old");
    const files = await zipFiles(tool, uploads, out, "screen", {
      storage,
      gallery: "g",
      ids: new Map([
        ["a.jpg", "p1"],
        ["b.jpg", "p2"],
        ["clip.mov", "p3"],
        ["hosted.mov", "p4"],
      ]),
      kept,
    });
    expect(files.map((f) => readFileSync(f, "utf8"))).toEqual([
      "kept screen",
      "hosted screen",
      "kept film",
      "hosted film",
    ]);
    // Stopped, it makes no more.
    const stop = new AbortController();
    stop.abort(new Error("stopped"));
    await expect(
      zipFiles(tool, uploads, scratch(), "screen", {
        storage,
        gallery: "g",
        ids: new Map(),
        job: { signal: stop.signal },
      }),
    ).rejects.toThrow("stopped");
    await expect(
      sendZip(storage, "g", [files[0] as string], "screen", undefined, stop.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(await storage.has(keys.zip("g", "screen"))).toBe(false);
  });

  test("a send's zips are filled from the downloads it just made", async () => {
    const d = await party();
    await send(d);
    const list = (zip: "share" | "screen") =>
      execFileSync("unzip", ["-Z1", join(bucket, keys.zip("lee-party", zip))], { encoding: "utf8" })
        .trim()
        .split("\n");
    expect(list("screen")).toEqual(["p1.jpg", "p2.jpg", "p3.jpg"]);
    expect(list("share")).toEqual(["p1-2048.jpg", "p2-2048.jpg", "p3-2048.jpg"]);
    // Each zip's file is the hosted download, byte for byte.
    const inZip = execFileSync("unzip", [
      "-p",
      join(bucket, keys.zip("lee-party", "screen")),
      "p2.jpg",
    ]);
    expect(inZip.equals(readFileSync(join(bucket, keys.screen("lee-party", "p2"))))).toBe(true);
  });

  test("a zip that goes before it has read its names fails the send, not the Site manager", async () => {
    const d = await party();
    const bin = scratch();
    writeFileSync(join(bin, "zip"), "#!/bin/sh\nexit 3\n", { mode: 0o755 });
    vi.stubEnv("PATH", `${bin}:${process.env["PATH"]}`);
    // More names than the pipe to zip holds: the rest are written to a closed input.
    const names = Array.from({ length: 40_000 }, () => join(d, "p1.jpg"));
    const loud: unknown[] = [];
    const hear = (error: unknown): void => void loud.push(error);
    process.on("uncaughtException", hear);
    try {
      await expect(sendZip(localStorage(scratch()), "g", names, "screen")).rejects.toThrow(
        "zip stopped with 3",
      );
      await new Promise((later) => setTimeout(later, 200));
    } finally {
      process.off("uncaughtException", hear);
      vi.unstubAllEnvs();
    }
    expect(loud).toEqual([]);
  });

  test("a zip too big for one upload doesn't go up", async () => {
    const d = await party();
    const storage = localStorage(scratch());
    expect(await sendZip(storage, "g", [join(d, "p1.jpg")], "screen", 1)).toBe(false);
    expect(await sendZip(storage, "g", [join(d, "p1.jpg")], "screen")).toBe(true);
    // The estimate is never under the real zip, so a zip it lets through fits.
    const files = ["p1.jpg", "p2.jpg", "p3.jpg"].map((f) => join(d, f));
    const dir = scratch();
    expect(await sendZip(localStorage(dir), "all", files, "share")).toBe(true);
    const real = statSync(join(dir, keys.zip("all", "share"))).size;
    expect(zipBytes(files)).toBeGreaterThanOrEqual(real);
    expect(zipBytes(files)).toBeLessThan(real + 2048);
  });

  test("a gallery's name must fit the Worker's", async () => {
    const call = planGallery(undefined as never, ["x/a.jpg"], "studio/clients/Bad_Name", {});
    await expect(call).rejects.toBeInstanceOf(InputError);
    await expect(call).rejects.toThrow(/lowercase letters/);
  });
});

/** Sends a folder to the gallery, every photo in it ticked unless `ticked` is false. */
const send = (d: string, dev = false, ticked = true) => {
  if (ticked) tickAll(G, d);
  return syncNow([d], { to: G }, dev ? { dev } : {});
};

/** The gallery's plan for a folder, every photo in it ticked. */
const plan = async (d: string, dev = false) => {
  tickAll(G, d);
  return (await planSync([d], { to: G }, dev ? { dev } : {})).items[0] as GalleryPlan;
};

/** The gallery's plan for a folder, with the ticks as they are. */
const planOf = async (d: string) => (await planSync([d], { to: G })).items[0] as GalleryPlan;

/** The plan's steps as outcome and name. */
const steps = (p: GalleryPlan) => p.steps.map((s) => [s.outcome, s.name, s.was]);

describe("syncing to a gallery", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("sends a folder, then only what changed, delivery by delivery", async () => {
    const d = await party();
    const dry = await plan(d);
    expect(dry).toMatchObject({
      kind: "gallery",
      path: G,
      id: "lee-party",
      ticked: { ticked: 3, of: 3 },
      counts: { new: 3 },
      zip: true,
      todo: true,
    });
    expect(has(keys.gallery("lee-party"))).toBe(false);

    const sent = await send(d);
    expect(sent.results).toEqual([{ path: G, counts: { new: 3 }, sent: 3, written: true }]);
    let g = galleryJson();
    expect(g).toMatchObject({
      id: "lee-party",
      title: "Lee party",
      date: "2026-06-14",
      cover: "p1",
    });
    expect(g.photos.map((p) => [p.id, p.w, p.h, p.delivery])).toEqual([
      ["p1", 48, 32, "1"],
      ["p2", 32, 48, "1"],
      ["p3", 48, 32, "1"],
    ]);
    expect(g.photos[0]?.fp).toMatch(/^[0-9a-f]{64}$/);
    for (const k of ["thumb", "web", "crop"] as const)
      expect(has(keys.size("lee-party", k, "p2"))).toBe(true);
    expect(has(keys.original("lee-party", "p2"))).toBe(true);
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([true, true]);

    const again = await send(d);
    expect(again.plan.items[0]).toMatchObject({ counts: { same: 3 }, todo: false });
    expect(again.results[0]).toMatchObject({ sent: 0, written: false });

    // A new photo, a re-edit and a rename.
    await photo(d, "p4.jpg", at("2026:06:14 21:00:00"), { color: "#444444" });
    await photo(d, "p1.jpg", at("2026:06:14 18:00:00"), { color: "#999999" });
    rmSync(join(d, "p3.jpg"));
    await photo(d, "p3-final.jpg", at("2026:06:14 20:00:00"), { color: "#333333" });
    const more = await send(d);
    const p = more.plan.items[0] as GalleryPlan;
    expect(steps(p)).toContainEqual(["re-edited", "p1.jpg", undefined]);
    expect(steps(p)).toContainEqual(["renamed", "p3-final.jpg", "p3.jpg"]);
    expect(more.results[0]).toMatchObject({
      counts: { new: 1, "re-edited": 1, same: 1, renamed: 1 },
      sent: 2,
    });
    g = galleryJson();
    expect(g.deliveries.map((x) => x.id)).toEqual(["1", "2"]);
    expect(g.photos.map((x) => [x.id, x.file, x.delivery])).toEqual([
      ["p1", "p1.jpg", "1"],
      ["p2", "p2.jpg", "1"],
      ["p3", "p3-final.jpg", "1"],
      ["p4", "p4.jpg", "2"],
    ]);
    const runs = JSON.parse(
      readFileSync(join(bucket, "galleries/lee-party/runs.json"), "utf8"),
    ) as { command: string; files: object }[];
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({
      command: "Site manager: sync",
      files: { "p4.jpg": "new", "p1.jpg": "re-edited" },
    });
  });

  test("a photo gone from the folder stays, a missing file is repaired, and an old gallery gets its fingerprints", async () => {
    const d = await party();
    await send(d);
    rmSync(join(d, "p3.jpg"));
    rmSync(join(bucket, keys.size("lee-party", "web", "p2")));
    const kept = await send(d);
    expect(steps(kept.plan.items[0] as GalleryPlan)).toEqual(
      expect.arrayContaining([
        ["missing", "p3.jpg", undefined],
        ["repaired", "p2.jpg", undefined],
      ]),
    );
    expect(has(keys.size("lee-party", "web", "p2"))).toBe(true);
    expect(galleryJson().photos).toHaveLength(3);

    // A photo sent before fingerprints were kept; and with a photo missing, a changed gallery has no zip.
    const g = galleryJson();
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...g,
        photos: g.photos.map((p) => (p.id === "p1" ? Object.assign({}, p, { fp: undefined }) : p)),
      }),
    );
    await photo(d, "p0.jpg", at("2026:06:14 17:00:00"), { color: "#555555" });
    const legacy = await send(d);
    // Its pixels can't be compared, so it goes again.
    expect(steps(legacy.plan.items[0] as GalleryPlan)).toContainEqual([
      "re-edited",
      "p1.jpg",
      undefined,
    ]);
    expect(legacy.results[0]).toMatchObject({ zipNote: "missing" });
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([false, false]);
    expect(galleryJson().photos.find((p) => p.id === "p1")?.fp).toMatch(/^[0-9a-f]{64}$/);

    // A missing photo with no fingerprint changes nothing, and gets no empty one written.
    const h = galleryJson();
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...h,
        photos: h.photos.map((p) => (p.id === "p0" ? Object.assign({}, p, { fp: undefined }) : p)),
      }),
    );
    rmSync(join(d, "p0.jpg"));
    expect((await send(d)).results[0]).toMatchObject({ written: false });
    expect(galleryJson().photos.find((p) => p.id === "p0")).not.toHaveProperty("fp");
  });

  test(
    "a photo gone from the folder that went up with its GPS is cleaned on the host",
    { timeout: 30_000 },
    async () => {
      const d = await party();
      await profiled(d, "p3.tif", ADOBE_RGB);
      video(d, "clip.mp4", {
        "Keys:CreationDate": "2026:06:14 21:00:00-05:00",
        "Keys:GPSCoordinates": "40.7, -74.0",
      });
      await send(d);
      const g = galleryJson();
      // As a gallery sent before files were cleaned: its files say where and with what.
      const files = ["p2", "p3"].flatMap((id) => [
        keys.original("lee-party", id),
        keys.share("lee-party", id),
        keys.screen("lee-party", id),
      ]);
      for (const k of [...files, keys.print("lee-party", "p3")])
        exif([
          "-q",
          "-overwrite_original",
          "-GPS:GPSLatitude=40.7",
          "-GPS:GPSLatitudeRef=N",
          "-ExifIFD:SerialNumber=0123456789",
          "-IFD0:HostComputer=Mark's Mac",
          join(bucket, k),
        ]);
      writeFileSync(
        join(bucket, keys.gallery("lee-party")),
        JSON.stringify({
          ...g,
          photos: g.photos.map((p) =>
            Object.assign({}, p, { clean: undefined, where: p.id === "p3" ? "Austin" : undefined }),
          ),
        }),
      );
      rmSync(join(d, "p3.jpg"));
      rmSync(join(d, "p3.tif"));
      rmSync(join(d, "p2.jpg"));
      rmSync(join(d, "clip.mp4"));
      // One whose original isn't there loses its downloads.
      rmSync(join(bucket, keys.original("lee-party", "p2")));
      const run = await send(d);
      expect(run.results[0]).toMatchObject({
        written: true,
        zipNote: "missing",
        // The one whose downloads were taken off the host is named.
        lost: ["p2.jpg"],
      });
      expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([false, false]);
      for (const k of [
        keys.original("lee-party", "p3"),
        keys.share("lee-party", "p3"),
        keys.screen("lee-party", "p3"),
        keys.print("lee-party", "p3"),
      ]) {
        expect(JSON.stringify(tagsOf(join(bucket, k), "-all:all"))).not.toMatch(/GPS|Serial|Mac/);
        expect(tagsOf(join(bucket, k), "-XMP-photoshop:City")).toMatchObject({
          "XMP-photoshop:City": "Austin",
        });
      }
      const clip = galleryJson().photos.find((p) => p.film) as Photo;
      expect(
        JSON.stringify(tagsOf(join(bucket, keys.original("lee-party", clip.id)), "-all:all")),
      ).not.toMatch(/GPS/);
      expect(has(keys.share("lee-party", "p2"))).toBe(false);
      expect(has(keys.screen("lee-party", "p2"))).toBe(false);
      expect(galleryJson().photos.every((p) => p.clean === true)).toBe(true);
      // Once clean, a missing photo changes nothing.
      expect((await send(d)).results[0]).toMatchObject({ written: false });
    },
  );

  test("a photo gone from the folder says only what the host still has of it", async () => {
    const d = await party();
    await profiled(d, "p1.tif", ADOBE_RGB);
    await hdrPhoto(d, "p4.jpg", at("2026:06:14 21:00:00"), 2600);
    await send(d);
    const g = galleryJson();
    expect(g.photos.find((p) => p.id === "p1")?.print).toBeDefined();
    expect(g.photos.find((p) => p.id === "p4")).toMatchObject({ hdr: true, shareHdr: true });
    // As sent before files were cleaned; then both leave the folder.
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...g,
        photos: g.photos.map((p) => Object.assign({}, p, { clean: undefined })),
      }),
    );
    for (const f of ["p1.jpg", "p1.tif", "p4.jpg"]) rmSync(join(d, f));
    // The print file is gone from the host, and so is the HDR photo's original.
    rmSync(join(bucket, keys.print("lee-party", "p1")));
    rmSync(join(bucket, keys.original("lee-party", "p4")));
    const run = await send(d);
    expect(run.results[0]).toMatchObject({ written: true, lost: ["p4.jpg"] });
    const now = galleryJson().photos;
    const p1 = now.find((p) => p.id === "p1") as Photo;
    expect([p1.clean, p1.print]).toEqual([true, undefined]);
    expect(has(keys.share("lee-party", "p1"))).toBe(true);
    const p4 = now.find((p) => p.id === "p4") as Photo;
    expect([p4.clean, p4.hdr, p4.shareHdr]).toEqual([true, true, undefined]);
    expect(has(keys.share("lee-party", "p4"))).toBe(false);
  });

  test("an HDR photo gone from the folder gets a Share download with its gain map, made on the host", async () => {
    const d = await party();
    await hdrPhoto(d, "p4.jpg", at("2026:06:14 21:00:00"), 2600);
    await send(d);
    const g = galleryJson();
    const hdr = g.photos.find((p) => p.file === "p4.jpg") as Photo;
    expect(hdr).toMatchObject({ hdr: true, shareHdr: true });
    // As if sent before Share kept the gain map: a plain JPEG, and no mark in its entry.
    const share = join(bucket, keys.share("lee-party", hdr.id));
    await sharp({ create: { width: 64, height: 36, channels: 3, background: "#777777" } })
      .jpeg()
      .toFile(share);
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...g,
        photos: g.photos.map((p) =>
          p.id === hdr.id ? Object.assign({}, p, { shareHdr: undefined }) : p,
        ),
      }),
    );
    rmSync(join(d, "p4.jpg"));
    expect((await plan(d)).todo).toBe(true);
    expect((await send(d)).results[0]).toMatchObject({ written: true });
    expect((await sharp(share).metadata()).gainMap).toBeDefined();
    expect(galleryJson().photos.find((p) => p.id === hdr.id)).toMatchObject({ shareHdr: true });
    expect((await send(d)).results[0]).toMatchObject({ written: false });
  });

  test("a missing photo whose files can't be made clean loses them, and the run goes on", async () => {
    const d = scratch();
    const host = scratch();
    const storage = localStorage(host);
    const file = await photo(d, "a.jpg");
    await sendPhoto(tool, storage, "g", "a", { file, kind: "image", facts: noFacts() });
    // A clean-up that breaks the picture is refused.
    const breaks = {
      run: async (args: readonly string[]) => {
        const out = args.at(-1) as string;
        writeFileSync(out, readFileSync(out).subarray(0, 200));
        return { out: "", err: "" };
      },
      json: async () => [],
    } as unknown as ExifTool;
    await cleanHosted(breaks, storage, "g", { ...pic("a.jpg"), id: "a" }, scratch());
    const gone = [keys.original("g", "a"), keys.share("g", "a"), keys.screen("g", "a")];
    expect(await Promise.all(gone.map((k) => storage.has(k)))).toEqual([false, false, false]);
    expect(await storage.has(keys.size("g", "web", "a"))).toBe(true);
    // Any other failure still stops the run.
    await sendPhoto(tool, storage, "g", "a", { file, kind: "image", facts: noFacts() });
    const fails = {
      run: async () => Promise.reject(new Error("exiftool stopped")),
      json: async () => Promise.reject(new Error("exiftool stopped")),
    } as unknown as ExifTool;
    await expect(
      cleanHosted(fails, storage, "g", { ...pic("a.jpg"), id: "a" }, scratch()),
    ).rejects.toThrow("exiftool stopped");
  });

  test("Lightroom keywords make the parts and tags, and only ticked photos go", async () => {
    const d = await party();
    const tagged = (time: string, keywords: string[], extra = {}) => ({
      ...at(time),
      "XMP-lr:HierarchicalSubject": keywords,
      "XMP-photoshop:City": "Austin",
      ...extra,
    });
    await photo(
      d,
      "p1.jpg",
      tagged("2026:06:14 18:00:00", ["Scene|Dinner|Toasts", "Who|Lee family|Lee"]),
      {
        color: "#111111",
      },
    );
    await photo(d, "p3.jpg", tagged("2026:06:14 20:00:00", ["Scene|Dancing", "What|Cake"]), {
      color: "#333333",
    });
    writeFileSync(join(d, "gallery.yaml"), "title: Lee turns 30\n");
    await photo(d, "p9.jpg", { ...at("2026:06:14 22:00:00"), "XMP-xmp:Rating": 5 });
    // Only the ticked photo goes; the rest say why they stay.
    tick(G, [join(d, "p9.jpg")]);
    const r = await send(d, false, false);
    const p = r.plan.items[0] as GalleryPlan;
    expect(p.ticked).toEqual({ ticked: 1, of: 4 });
    expect(p.kept.join("\n")).toMatch(/p1\.jpg: it isn't ticked for the gallery/);
    await send(d);
    const g = galleryJson();
    expect(g).toMatchObject({
      title: "Lee turns 30",
      date: "2026-06-14",
      parts: [{ id: "dinner" }, { id: "dancing" }],
    });
    expect(g.photos.map((x) => [x.file, x.part, x.who, x.what, x.scene, x.where])).toEqual([
      ["p1.jpg", "dinner", ["Lee family|Lee"], undefined, ["Dinner|Toasts"], "Austin"],
      ["p2.jpg", "dinner", undefined, undefined, undefined, undefined],
      ["p3.jpg", "dancing", undefined, ["Cake"], ["Dancing"], "Austin"],
      ["p9.jpg", "dancing", undefined, undefined, undefined, undefined],
    ]);
  });

  test("a folder's route sends it to a gallery, its ticked photos alone", async () => {
    const d = await party();
    await photo(d, "p9.jpg", { ...at("2026:06:14 22:00:00"), "XMP-xmp:Rating": 5 });
    tick(G, [join(d, "p9.jpg")]);
    const { plan: p } = await syncNow([d], { routes: () => [{ item: G }] });
    expect(p.items[0]).toMatchObject({ kind: "gallery", counts: { new: 1 } });
    expect(galleryJson().photos.map((x) => x.file)).toEqual(["p9.jpg"]);
  });

  test("keeps what a gallery doesn't take, and sends nothing when nothing is left", async () => {
    const d = join(scratch(), "Lee");
    mkdirSync(d);
    other(d, "plans.3mf");
    await photo(d, "notime.jpg");
    renameSync(await photo(d, "phone.jpg", at("2026:06:14 18:00:00")), join(d, "phone.heic"));
    const r = await send(d);
    const p = r.plan.items[0] as GalleryPlan;
    const kept = p.kept.join("\n");
    expect(kept).toContain(
      "plans.3mf: a client gallery takes pictures and films only, so it stays",
    );
    expect(kept).toContain("notime.jpg: it has no capture time; set one first");
    // A JPEG named as a HEIC stays on any system: exiftool refuses to write its clean original.
    expect(kept).toContain(
      "phone.heic: it is named as a HEIC but isn't one inside: rename it to what it is (most often .jpg) to send it",
    );
    // A HEIC goes, as an album's does, where a Mac converts it; anywhere else it stays.
    const real = join(scratch(), "real.heic");
    writeFileSync(real, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic")]));
    const heic = {
      kind: "image",
      name: "real.heic",
      file: real,
      facts: { taken: "2026-06-14 18:00:00" },
    } as unknown as Upload;
    expect(galleryKeeps({ ...heic, file: join(d, "phone.heic") }, true, "darwin")).toContain(
      "isn't one inside",
    );
    expect(galleryKeeps(heic, true, "darwin")).toBeUndefined();
    expect(galleryKeeps(heic, true, "linux")).toContain("only a Mac can convert");
    expect(galleryKeeps({ ...heic, name: "raw.dng" }, true, "darwin")).toBe(
      "export it as a JPEG to send it",
    );
    expect(p.todo).toBe(false);
    expect(r.results[0]).toMatchObject({ sent: 0, written: false });
  });

  test("a film goes up as 1080p (and 4K) copies, its sizes made from its poster", async () => {
    const d = await party();
    video(
      d,
      "toast.mp4",
      { "Keys:CreationDate": "2026:06:14 18:30:00-05:00" },
      { color: "#884422", width: 64, height: 36 },
    );
    expect((await send(d)).results[0]).toMatchObject({ counts: { new: 4 }, sent: 4 });
    const film = galleryJson().photos.find((p) => p.file === "toast.mp4") as Photo;
    expect(film).toMatchObject({
      id: "toast",
      w: 64,
      h: 36,
      film: { copies: [1080], duration: "0:01" },
    });
    expect(has(keys.film("lee-party", "toast", 1080))).toBe(true);
    for (const k of ["thumb", "web", "crop"] as const)
      expect(has(keys.size("lee-party", k, "toast"))).toBe(true);
    expect(has(keys.original("lee-party", "toast"))).toBe(true);
    // A film kept as it was stays a film; one taken out loses its copies too.
    expect((await plan(d)).counts).toEqual({ same: 4 });
    rmSync(join(bucket, keys.film("lee-party", "toast", 1080)));
    expect(steps((await send(d)).plan.items[0] as GalleryPlan)).toContainEqual([
      "repaired",
      "toast.mp4",
      undefined,
    ]);
    expect(galleryJson().photos.find((p) => p.id === "toast")?.film).toEqual({
      copies: [1080],
      duration: "0:01",
    });
    rmSync(join(d, "toast.mp4"));
    expect(steps((await send(d)).plan.items[0] as GalleryPlan)).toContainEqual([
      "missing",
      "toast.mp4",
      undefined,
    ]);
    expect(galleryJson().photos.find((p) => p.id === "toast")?.film).toBeDefined();
    await previewed(
      (job) => removeFiles(G, ["toast.mp4"], job),
      (preview) => preview.removed,
    );
    expect(has(keys.film("lee-party", "toast", 1080))).toBe(false);
  });

  test("a gallery.yaml edit alone updates the gallery, and a gallery with no zip isn't asked about again", async () => {
    const d = await party();
    await send(d);
    writeFileSync(join(d, "gallery.yaml"), "title: Lee turns 30\ndate: 2026-06-14\n");
    expect(await plan(d)).toMatchObject({ details: true, todo: true, counts: { same: 3 } });
    expect((await send(d)).results[0]).toMatchObject({ sent: 0, written: true });
    expect(galleryJson().title).toBe("Lee turns 30");
    expect((await plan(d)).todo).toBe(false);

    // With a photo gone from the folder there can be no zip, so nothing is left to do.
    rmSync(join(d, "p3.jpg"));
    for (const z of ZIPS) rmSync(join(bucket, keys.zip("lee-party", z)));
    expect((await plan(d)).todo).toBe(false);
    // Back in the folder, the zip is made again.
    await photo(d, "p3.jpg", at("2026:06:14 20:00:00"), { color: "#333333" });
    expect(await plan(d)).toMatchObject({ zip: true, todo: true });
    await send(d);
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([true, true]);
  });

  test("gallery.yaml's page goes up in gallery.json, checked against the photos, with its towns' pins", async () => {
    const d = await party();
    tag(join(d, "p1.jpg"), {
      "XMP-photoshop:City": "Ushuaia",
      "XMP-photoshop:Country": "Argentina",
    });
    tag(join(d, "p2.jpg"), { "XMP-photoshop:City": "Nowhere Special Here" });
    writeFileSync(
      join(d, "gallery.yaml"),
      "title: Lee party\nbody:\n  - text: Welcome! # to the client\n  - note: Cake next.\n    id: hi\n    after: p1\n",
    );
    await send(d);
    const g = galleryJson();
    expect(g.page).toEqual({
      intro: "Welcome!",
      blocks: [{ id: "hi", type: "note", text: "Cake next.", at: { after: "p1" } }],
    });
    expect(Object.keys(g.places ?? {})).toEqual(["Ushuaia"]);
    expect(g.places?.["Ushuaia"]?.pin[0]).toBeCloseTo(-54.8, 0);
    expect(g.places?.["Ushuaia"]?.country).toBe("Argentina");
    // A page naming a photo the gallery hasn't stops the run before anything goes up.
    writeFileSync(join(d, "gallery.yaml"), "body:\n  - note: Gone.\n    id: hi\n    after: nope\n");
    await expect(plan(d)).rejects.toThrow(
      /^Send stops until .*gallery\.yaml is fixed\. The words “hi”: the gallery has no photo nope\.$/,
    );
    // A section is named by its title, with what to do.
    writeFileSync(join(d, "gallery.yaml"), "body:\n  - section: The ceremony\n    scene: [Vows]\n");
    await expect(plan(d)).rejects.toThrow(
      "Section “The ceremony”: no photo has the scene tag “Vows” yet. Tag the photos for it in Photos, or change the section on the gallery's Page.",
    );
    // One laid out the old way waits to be converted in the panel; a page that says nothing is none.
    writeFileSync(join(d, "gallery.yaml"), "intro: Old.\n");
    await expect(plan(d)).rejects.toThrow("lays its page out the old way");
    writeFileSync(join(d, "gallery.yaml"), "body:\n  - text: 3\n");
    await expect(plan(d)).rejects.toThrow(/gallery\.yaml: body\.0/);
    writeFileSync(join(d, "gallery.yaml"), "title: Lee party\n");
    const over = (await planSync([d], { to: G })).items[0] as GalleryPlan;
    expect(
      galleryOf("lee-party", over.yaml as never, over.shots, undefined, "d").page,
    ).toBeUndefined();
  });

  test("a town's pin is looked up in its photos' country; one only kept photos name keeps its pin", async () => {
    const asked: string[] = [];
    const places = {
      named: (name: string) => {
        asked.push(name);
        return Promise.resolve(
          name === "Paris,US"
            ? { country: "United States", at: { lat: 33.66, lon: -95.56 } }
            : undefined,
        );
      },
      located: () => Promise.resolve(undefined),
    } as never;
    expect(
      await pinsOf(
        places,
        [inTown("Paris"), inTown("Paris", "US"), inTown("Lima"), inTown("Nowhere")],
        {
          Lima: { pin: [-12, -77], country: "Peru" },
        },
      ),
    ).toEqual({
      Paris: { pin: [33.66, -95.56], country: "United States" },
      Lima: { pin: [-12, -77], country: "Peru" },
    });
    expect(asked).toEqual(["Paris,US", "Nowhere"]);
  });

  test("an empty folder, or photos in subfolders, are refused before anything is read", async () => {
    const empty = join(scratch(), "Empty");
    mkdirSync(empty);
    await expect(send(empty)).rejects.toThrow("no files in");
    const d = await party();
    mkdirSync(join(d, "More"));
    await photo(join(d, "More"), "p1.jpg", at("2026:06:14 23:00:00"));
    await expect(send(d)).rejects.toThrow("sent from one folder, with no subfolders");
    expect(has(keys.gallery("lee-party"))).toBe(false);
    rmSync(join(d, "More"), { recursive: true });
    // Another folder named beside it is not one above it: the gallery's own folder is sent.
    const beside = join(dirname(d), "Beside");
    mkdirSync(beside);
    expect((await syncNow([beside, d], { to: G })).plan.items).toHaveLength(1);
    rmSync(beside, { recursive: true });
    await expect(send(dirname(d))).rejects.toThrow(
      `a client gallery is sent from the folder that holds its photos: ${dirname(d)} has them in ${d}, so name that folder`,
    );
  });

  test("dev uses the dev bucket where there is one", async () => {
    const d = await party();
    expect((await send(d, true)).plan.items[0]).toMatchObject({ dev: true });
    expect(clientFromEnv(true).dev).toBe(true);
    expect((await plan(d, true)).counts).toEqual({ same: 3 });
  });

  test("a new photo never takes a removed photo's id", async () => {
    const d = await party();
    await send(d);
    await previewed(
      (job) => removeFiles(G, ["p1.jpg"], job),
      (preview) => preview.removed,
    );
    await photo(d, "p1.jpg", at("2026:06:14 18:00:00"), { color: "#777777" });
    expect(steps(await plan(d))).toContainEqual(["new", "p1.jpg", undefined]);
    await send(d);
    expect(galleryJson().photos.find((p) => p.file === "p1.jpg")?.id).toBe("p1-2");
  });

  test("a renamed photo that needed repair makes the zip again, with its new name", async () => {
    const d = await party();
    await send(d);
    renameSync(join(d, "p2.jpg"), join(d, "p2-final.jpg"));
    rmSync(join(bucket, keys.size("lee-party", "web", "p2")));
    expect(steps((await send(d)).plan.items[0] as GalleryPlan)).toContainEqual([
      "repaired",
      "p2-final.jpg",
      undefined,
    ]);
    const names = (z: "share" | "screen") =>
      execFileSync("unzip", ["-Z1", join(bucket, keys.zip("lee-party", z))], { encoding: "utf8" });
    expect(names("screen")).toContain("p2-final.jpg");
    expect(names("screen")).not.toContain("p2.jpg\n");
    expect(names("share")).toContain("p2-final-2048.jpg");
    expect(names("share")).not.toContain("p2-2048.jpg\n");
  });

  test("a re-edited film loses the copies its new version doesn't have", async () => {
    const d = await party();
    video(d, "toast.mp4", { "Keys:CreationDate": "2026:06:14 18:30:00-05:00" });
    await send(d);
    // As if the film had gone up in 4K before.
    const g = galleryJson();
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({
        ...g,
        photos: g.photos.map((p) =>
          p.id === "toast"
            ? Object.assign({}, p, { film: { copies: [1080, 2160], duration: "0:01" } })
            : p,
        ),
      }),
    );
    writeFileSync(join(bucket, keys.film("lee-party", "toast", 2160)), "4k");
    rmSync(join(d, "toast.mp4"));
    video(
      d,
      "toast.mp4",
      { "Keys:CreationDate": "2026:06:14 18:30:00-05:00" },
      { color: "#224488" },
    );
    expect(steps((await send(d)).plan.items[0] as GalleryPlan)).toContainEqual([
      "re-edited",
      "toast.mp4",
      undefined,
    ]);
    expect(has(keys.film("lee-party", "toast", 2160))).toBe(false);
    expect(has(keys.film("lee-party", "toast", 1080))).toBe(true);
  });

  test("a film named like a still, and a file too big for one upload, stay with a reason", async () => {
    const d = await party();
    await photo(d, "clip.jpg", at("2026:06:14 18:10:00"));
    video(d, "clip.mp4", { "Keys:CreationDate": "2026:06:14 18:10:00-05:00" });
    // A sparse file: over the limit on disk, with no 5 GB written.
    truncateSync(join(d, "p3.jpg"), 5 * 1024 ** 3);
    const kept = (await send(d)).plan.items[0] as GalleryPlan;
    expect(kept.kept.join("\n")).toMatch(/clip\.mp4: it goes with a still of the same name/);
    expect(kept.kept.join("\n")).toMatch(/p3\.jpg: it is over 4\.9 GB, too big for one upload/);
    expect(galleryJson().photos.map((p) => p.file)).toEqual(["p1.jpg", "clip.jpg", "p2.jpg"]);
  });

  test("a gallery sent before ticking starts with every photo it has ticked, so its next Send drops nothing", async () => {
    const d = await party();
    await send(d);
    // The list as an old gallery meets it: none on this machine yet.
    rmSync(tickedDir(), { recursive: true, force: true });
    await photo(d, "p4.jpg", at("2026:06:14 21:00:00"), { color: "#444444" });
    const p = (await send(d, false, false)).plan.items[0] as GalleryPlan;
    expect(p.counts).toEqual({ same: 3 });
    expect(p.ticked).toEqual({ ticked: 3, of: 4 });
    expect(p.kept.join("\n")).toMatch(/p4\.jpg: it isn't ticked for the gallery/);
    expect(galleryJson().photos.map((x) => x.file)).toEqual(["p1.jpg", "p2.jpg", "p3.jpg"]);
    // A gallery never sent starts with nothing ticked.
    expect(readTicked("studio/clients/never-sent")).toMatchObject({ ticked: [], from: "new" });
  });

  test("another folder's photo of a ticked name isn't ticked, sent or not", async () => {
    const d = await party();
    // Another folder, with another photo under a name ticked in the first.
    const e = join(scratch(), "Other party");
    mkdirSync(e);
    await photo(e, "p1.jpg", at("2026:07:01 18:00:00"), { color: "#abcdef" });
    // Before any Send: p1.jpg is ticked in the gallery's folder only.
    tick(G, [join(d, "p1.jpg")]);
    const before = (await planSync([e], { to: G })).items[0] as GalleryPlan;
    expect(before.ticked).toEqual({ ticked: 0, of: 1 });
    expect(before.kept.join("\n")).toMatch(/p1\.jpg: it isn't ticked for the gallery/);
    // And once the gallery's own p1.jpg is with the client.
    await send(d);
    const after = (await planSync([e], { to: G })).items[0] as GalleryPlan;
    expect(after.ticked).toEqual({ ticked: 0, of: 1 });
    expect(after.gallerySteps.some((s) => s.upload?.file === join(e, "p1.jpg"))).toBe(false);
  });

  test("a write to gallery.json after the preview is kept, and this run's page is not written", async () => {
    const d = await party();
    await send(d);
    await photo(d, "p4.jpg", at("2026:06:14 21:00:00"), { color: "#444444" });
    tick(G, [join(d, "p4.jpg")]);
    const p = await planSync([d], { to: G });
    const theirs = { ...galleryJson(), title: "Lee's party, renamed elsewhere" };
    await expect(
      sendSync(p, {
        // Another writer, once the photos start going up (after the preview's check).
        progress: (done) => {
          if (done) writeFileSync(join(bucket, keys.gallery("lee-party")), JSON.stringify(theirs));
        },
      }),
    ).rejects.toThrow(`${G} changed since the preview, so its page wasn't written`);
    expect(galleryJson().title).toBe(theirs.title);
    expect(galleryJson().photos).toHaveLength(3);
    // The page it has still names three photos, so the zips of those three stay.
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([true, true]);
    // The photo that went up is noted on this machine, so the next send takes it as sent: its
    // files aren't made or put up again, and the page then names it.
    const journal = sentFile(clientFromEnv(false).name, "lee-party");
    expect(readFileSync(journal, "utf8").trim().split("\n")).toHaveLength(1);
    const original = join(bucket, keys.original("lee-party", "p4"));
    const went = statSync(original).mtimeMs;
    // A line cut short by a crash is passed by.
    appendFileSync(journal, '{"photo":"p9","fp"');
    expect((await send(d)).results[0]).toMatchObject({ written: true, sent: 1 });
    expect(statSync(original).mtimeMs).toBe(went);
    expect(galleryJson().photos.map((x) => x.id)).toContain("p4");
    expect(existsSync(journal)).toBe(false);
  });

  test("a page written while the preview is made is refused as one written since", async () => {
    const d = await party();
    await send(d);
    await photo(d, "p4.jpg", at("2026:06:14 21:00:00"), { color: "#444444" });
    tick(G, [join(d, "p4.jpg")]);
    const elsewhere = { ...galleryJson(), title: "Renamed elsewhere" };
    // The plan has read the page, and is still reading the photos.
    const p = await planSync(
      [d],
      { to: G },
      {
        progress: () =>
          writeFileSync(join(bucket, keys.gallery("lee-party")), JSON.stringify(elsewhere)),
      },
    );
    expect(galleryJson().title).toBe("Renamed elsewhere");
    await refused(sendSync(p), "changed since the preview, so nothing was sent");
    expect(has(keys.original("lee-party", "p4"))).toBe(false);
  });

  test("a send over a page written since the preview is refused before any file goes up", async () => {
    const d = await party();
    await send(d);
    await photo(d, "p1.jpg", at("2026:06:14 18:00:00"), { color: "#aaaaaa" });
    await photo(d, "p4.jpg", at("2026:06:14 21:00:00"), { color: "#444444" });
    tick(G, [join(d, "p4.jpg")]);
    const p = await planSync([d], { to: G });
    const was = readFileSync(join(bucket, keys.original("lee-party", "p1")));
    writeFileSync(
      join(bucket, keys.gallery("lee-party")),
      JSON.stringify({ ...galleryJson(), title: "Renamed elsewhere" }),
    );
    await refused(sendSync(p), "changed since the preview, so nothing was sent");
    // The re-edited photo's file there is the one the page shows, not the new one.
    expect(readFileSync(join(bucket, keys.original("lee-party", "p1"))).equals(was)).toBe(true);
    expect(has(keys.original("lee-party", "p4"))).toBe(false);
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([true, true]);
    expect(existsSync(sentFile(clientFromEnv(false).name, "lee-party"))).toBe(false);
  });

  test("a photo ticked by its file, sent, then renamed stays ticked: the send notes its pixels", async () => {
    const d = await party();
    await send(d);
    expect(readTicked(G).ticked.every((e) => e.fingerprint !== undefined)).toBe(true);
    renameSync(join(d, "p1.jpg"), join(d, "p1-final.jpg"));
    expect(steps(await planOf(d))).toContainEqual(["renamed", "p1-final.jpg", "p1.jpg"]);
    await sendSync(await planSync([d], { to: G }));
    // Two sends on, it is still the gallery's photo, not one to take off.
    const third = await planOf(d);
    expect(third.ticked).toEqual({ ticked: 3, of: 3 });
    expect(third.counts).toEqual({ same: 3 });
    expect(galleryJson().photos.map((x) => x.file)).toContain("p1-final.jpg");
  });

  test("a preview client's send notes nothing on the gallery's ticked list", async () => {
    const d = await party();
    tickAll(G, d);
    const client = { ...clientFromEnv(false), name: "preview" };
    await syncNow([d], { to: G }, { client });
    expect(readTicked(G).ticked.every((e) => e.fingerprint === undefined)).toBe(true);
  });

  test("a file whose extension changed case is the same photo, and the cover is found by any case", async () => {
    const d = await party();
    writeFileSync(join(d, "gallery.yaml"), "cover: P2.JPG\n");
    await send(d);
    expect(galleryJson().cover).toBe("p2");
    renameSync(join(d, "p3.jpg"), join(d, "p3.JPG"));
    const p = await planOf(d);
    expect(steps(p)).toContainEqual(["renamed", "p3.JPG", "p3.jpg"]);
    expect(p.counts).toEqual({ same: 2, renamed: 1 });
  });

  test("a cover that is in the folder and not ticked is said so; a bad gallery.yaml is yours to fix", async () => {
    const d = await party();
    tick(G, [join(d, "p1.jpg"), join(d, "p2.jpg")]);
    writeFileSync(join(d, "gallery.yaml"), "cover: p3.jpg\n");
    await refused(
      planSync([d], { to: G }),
      "Its cover, p3.jpg, is in the folder but doesn't go to the gallery (it isn't ticked for the gallery): tick it, or name another cover.",
    );
    writeFileSync(join(d, "gallery.yaml"), "cover: gone.jpg\n");
    await refused(planSync([d], { to: G }), "the cover gone.jpg isn't among the gallery's photos");
    writeFileSync(join(d, "gallery.yaml"), "title: [unclosed\n");
    await refused(planSync([d], { to: G }), "gallery.yaml can't be read as YAML");
    writeFileSync(join(d, "gallery.yaml"), "parts: []\n");
    await refused(planSync([d], { to: G }), "parts");
    writeFileSync(join(d, "gallery.yaml"), "body:\n  - section: 3\n");
    await refused(planSync([d], { to: G }), "gallery.yaml");
    expect(has(keys.gallery("lee-party"))).toBe(false);
  });

  test("the rest of a gallery's page can be hidden, and stays hidden through a send", async () => {
    const d = await party();
    writeFileSync(
      join(d, "gallery.yaml"),
      "body:\n  - section: First\n    items: [p1]\nrest: hidden\n",
    );
    await send(d);
    expect(galleryJson().page).toMatchObject({ rest: "hidden" });
    expect((await planOf(d)).todo).toBe(false);
  });

  test("a zip that comes out too big is noted, and not made again until the photos change", async () => {
    const d = await party();
    tickAll(G, d);
    const first = await sendGallery(tool, await planOf(d), {}, 1);
    expect(first.zipNote).toBe("too big");
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([false, false]);
    // Nothing is left to do: the zips aren't offered again for the same photos.
    expect(await planOf(d)).toMatchObject({ zip: false, todo: false });
    // A details edit alone doesn't try them again, and keeps the note.
    writeFileSync(join(d, "gallery.yaml"), "title: Lee turns 30\n");
    const edit = await planOf(d);
    expect(edit).toMatchObject({ zip: false, todo: true });
    expect((await sendGallery(tool, edit, {})).zipNote).toBeUndefined();
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([false, false]);
    expect((await planOf(d)).zip).toBe(false);
    // A new photo changes what the zips hold: they are made, at the size one upload takes.
    await photo(d, "p4.jpg", at("2026:06:14 21:00:00"), { color: "#444444" });
    const more = await plan(d);
    expect(more.zip).toBe(true);
    expect((await sendGallery(tool, more, {})).zipNote).toBeUndefined();
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([true, true]);
  });

  test("each zip is sized by what it holds: big originals keep the small Share zip", async () => {
    const d = await party();
    expect((await plan(d)).zipFits).toEqual({ share: true, screen: true });
    // Sparse files: each fits one upload, both together are over a zip's limit, with nothing
    // that size written.
    truncateSync(join(d, "p1.jpg"), 2_800_000_000);
    truncateSync(join(d, "p2.jpg"), 2_800_000_000);
    const p = await plan(d);
    expect(p.zipFits).toEqual({ share: true, screen: false });
    expect(p.zip).toBe(true);
    rmSync(join(d, "p1.jpg"));
    rmSync(join(d, "p2.jpg"));
  });

  test("a photo a stopped run sent goes again once its files there are gone, or by force", async () => {
    const d = await party();
    tickAll(G, d);
    const p = await planSync([d], { to: G });
    await expect(
      sendSync(p, {
        progress: (done) => {
          if (done) writeFileSync(join(bucket, keys.gallery("lee-party")), "{}");
        },
      }),
    ).rejects.toThrow("changed since the preview");
    rmSync(join(bucket, keys.gallery("lee-party")));
    const original = (id: string) => join(bucket, keys.original("lee-party", id));
    const went = statSync(original("p2")).mtimeMs;
    // One whose file is gone from the host is sent again; the others are taken as sent.
    rmSync(original("p1"));
    await send(d);
    expect(existsSync(original("p1"))).toBe(true);
    expect(statSync(original("p2")).mtimeMs).toBe(went);
    // A forced run sends every photo again, whatever an earlier one noted.
    const journal = sentFile(clientFromEnv(false).name, "lee-party");
    mkdirSync(dirname(journal), { recursive: true });
    const p2 = galleryJson().photos.find((x) => x.id === "p2") as Photo;
    writeFileSync(
      journal,
      `${JSON.stringify({ photo: "p2", fp: p2.fp, sent: { w: 1, h: 1, clean: true } })}\n`,
    );
    await syncNow([d], { to: G, force: true });
    expect(statSync(original("p2")).mtimeMs).toBeGreaterThan(went);
    expect(galleryJson().photos.find((x) => x.id === "p2")?.w).toBe(p2.w);
  });

  test("a delivery is dated by this machine's day, not the UTC one", async () => {
    vi.stubEnv("TZ", "America/Chicago");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-15T01:30:00Z") });
    try {
      expect(localDay()).toBe("2026-06-14");
      const d = await party();
      await send(d);
      expect(galleryJson().deliveries).toEqual([{ id: "1", date: "2026-06-14" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a run can be stopped between photos", async () => {
    const d = await party();
    const stop = new AbortController();
    stop.abort(new Error("stopped"));
    await expect(syncNow([d], { to: G }, { signal: stop.signal })).rejects.toThrow("stopped");
  });
});

describe("removing a gallery's photos", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("takes named photos out and deletes their files at once", async () => {
    const d = await party();
    await send(d);
    await refused(removeFiles(G, []), "nothing goes unnamed");
    await refused(removeFiles(G, ["nope.jpg"]), "has no photo nope.jpg");
    await refused(removeFiles(G, ["p1.jpg", "p2.jpg", "p3.jpg"]), "remove the whole gallery");
    expect(await removeFiles(G, ["p1.jpg"], { dryRun: true })).toEqual({
      path: G,
      removed: ["p1.jpg"],
      albumFacts: {},
      written: false,
    });
    expect(galleryJson().photos).toHaveLength(3);
    expect(
      (
        await previewed(
          (job) => removeFiles(G, ["P1.JPG", "p1.jpg"], job),
          (preview) => preview.removed,
        )
      ).removed,
    ).toEqual(["p1.jpg"]);
    const g = galleryJson();
    expect(g.photos.map((p) => p.id)).toEqual(["p2", "p3"]);
    expect(g.cover).toBe("p2");
    expect(has(keys.original("lee-party", "p1"))).toBe(false);
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([false, false]);
    await previewed(
      (job) => removeFiles(G, ["p3.jpg"], job),
      (preview) => preview.removed,
    );
    expect(galleryJson().cover).toBe("p2");
    await refused(removeFiles("studio/clients/nobody", ["a.jpg"]), "has no gallery");
  });

  test("by entry, names photos by their ids, which two files of one name can't share", async () => {
    const d = await party();
    await send(d);
    await refused(removeFiles(G, ["p1.jpg"], {}, "entry"), "has no photo p1.jpg");
    expect(await removeFiles(G, ["p2"], { dryRun: true }, "entry")).toMatchObject({
      removed: ["p2"],
    });
    await expect(removeFiles(G, ["p2"], { confirm: ["p2.jpg"] }, "entry")).rejects.toThrow(
      "it changed since the preview",
    );
    expect(
      (
        await previewed(
          (job) => removeFiles(G, ["p2"], job, "entry"),
          (preview) => preview.removed,
        )
      ).removed,
    ).toEqual(["p2"]);
    expect(galleryJson().photos.map((p) => p.id)).toEqual(["p1", "p3"]);
  });

  test("a removal that would leave no photo, as another took the rest, changes nothing", async () => {
    const d = await party();
    await send(d);
    const before = runNotes().length;
    // Another removal lands between this one's look and its write.
    const job = {
      confirm: ["p1.jpg", "p2.jpg"],
      begin: () => {
        const now = galleryJson();
        writeFileSync(
          join(bucket, keys.gallery("lee-party")),
          JSON.stringify({ ...now, photos: now.photos.filter((p) => p.id !== "p3"), cover: "p1" }),
        );
      },
    };
    await refused(removeFiles(G, ["p1.jpg", "p2.jpg"], job), "remove the whole gallery instead");
    expect(galleryJson().photos.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(runNotes()).toHaveLength(before);
    expect(has(keys.original("lee-party", "p1"))).toBe(true);
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([true, true]);
  });

  test("a removal another one overtakes as it writes takes its run note back", async () => {
    const d = await party();
    await send(d);
    const before = runNotes().length;
    const real = clientFromEnv(false);
    // The rest of the photos go as this removal deletes the downloads, after its last look.
    const storage: typeof real.storage = {
      ...real.storage,
      async delete(key) {
        if (key === keys.zip("lee-party", "share")) {
          const now = galleryJson();
          writeFileSync(
            join(bucket, keys.gallery("lee-party")),
            JSON.stringify({ ...now, photos: now.photos.filter((p) => p.id === "p1") }),
          );
        }
        await real.storage.delete(key);
      },
    };
    await refused(
      removeFiles(G, ["p1.jpg"], { confirm: ["p1.jpg"], client: { ...real, storage } }),
      "remove the whole gallery instead",
    );
    expect(galleryJson().photos.map((p) => p.id)).toEqual(["p1"]);
    expect(runNotes()).toHaveLength(before);
    expect(has(keys.original("lee-party", "p1"))).toBe(true);
  });

  test("a preview client's photos are removed from its own gallery, and a name is checked", async () => {
    const d = await party();
    await send(d);
    const client = { ...clientFromEnv(false), name: "preview", storage: localStorage(scratch()) };
    await refused(removeFiles(G, ["p1.jpg"], { client }), "has no gallery in preview");
    await refused(
      removePhotos("studio/clients/Not_A-Name", ["p1.jpg"]),
      "a gallery's name is lowercase letters, digits and dashes",
    );
    const stop = new AbortController();
    stop.abort(new Error("stopped"));
    await expect(
      removeFiles(G, ["p1.jpg"], { confirm: ["p1.jpg"], signal: stop.signal }),
    ).rejects.toThrow("stopped");
    expect(galleryJson().photos).toHaveLength(3);
  });

  test("a file that won't delete is left as a stray, for a host check to delete", async () => {
    const d = await party();
    await send(d);
    // A folder where the original was: the local bucket can't delete it as a file.
    const original = join(bucket, keys.original("lee-party", "p1"));
    rmSync(original);
    mkdirSync(join(original, "stuck"), { recursive: true });
    await expect(removeFiles(G, ["p1.jpg"], { confirm: ["p1.jpg"] })).rejects.toThrow(
      `a host check of ${G} deletes the files left`,
    );
    expect(galleryJson().photos.map((p) => p.id)).toEqual(["p2", "p3"]);
    expect(ZIPS.map((z) => has(keys.zip("lee-party", z)))).toEqual([false, false]);
  });
});

/** A gallery entry taken in a town. */
const entry = (id: string, part: string, where: string): Photo => ({
  id,
  taken: `2026-06-14T1${id.slice(1)}:00:00`,
  w: 3000,
  h: 2000,
  part,
  delivery: part,
  file: `IMG_${id}.jpg`,
  where,
});

describe("a gallery without some of its photos", { tags: ["smoke"] }, () => {
  const gallery: Gallery = {
    id: "alex-sam",
    title: "Alex and Sam",
    date: "2026-06-14",
    cover: "p1",
    parts: [
      { id: "a", title: "Getting ready" },
      { id: "b", title: "Party" },
    ],
    deliveries: [
      { id: "a", date: "2026-06-20" },
      { id: "b", date: "2026-06-21" },
    ],
    photos: [entry("p1", "a", "Lakeside"), entry("p2", "b", "Hill"), entry("p3", "a", "Lakeside")],
    places: { Lakeside: { pin: [1, 2] }, Hill: { pin: [3, 4] } },
    page: {
      top: { covers: ["p2", "p3"] },
      intro: "Welcome!",
      sections: [{ id: "picked", rule: { items: ["p2", "p3"] } }],
      blocks: [{ id: "by-p2", type: "note", text: "Dance", at: { after: "p2" } }],
    },
  };

  test("names none of them: not as a cover, a pick, a pin or beside a block", () => {
    const left = galleryWithout(gallery, new Set(["p1", "p2"]));
    expect(left).toMatchObject({
      cover: "p3",
      parts: [{ id: "a" }],
      deliveries: [{ id: "a" }],
      places: { Lakeside: { pin: [1, 2] } },
    });
    expect(left.photos.map((p) => p.id)).toEqual(["p3"]);
    expect(left.page).toEqual({
      top: { covers: ["p3"] },
      intro: "Welcome!",
      flow: "time",
      sections: [{ id: "picked", rule: { items: ["p3"] } }],
      blocks: [],
    });
  });

  test("refuses to leave the gallery with no photo", () => {
    expect(() => galleryWithout(gallery, new Set(["p1", "p2", "p3"]))).toThrow(InputError);
  });

  test("a page that already fails its checks, or none, stays as it was", () => {
    const bad = { ...gallery, page: { top: { covers: ["p9"] } } };
    expect(galleryWithout(bad, new Set(["p2"])).page).toEqual({ top: { covers: ["p9"] } });
    const { page: _p, places: _l, ...plain } = gallery;
    const left = galleryWithout(plain, new Set(["p2"]));
    expect(left).not.toHaveProperty("page");
    expect(left).not.toHaveProperty("places");
    expect(left.cover).toBe("p1");
  });
});

describe("a page problem, in a client gallery's words", { tags: ["smoke"] }, () => {
  test("by section title, a photo as a photo, and what to do; a line it doesn't know as it is", () => {
    const titles = new Map([["hill", "On the hill"]]);
    expect(plainProblem('section "hill": no picture or film was taken in "Lyon"', titles)).toBe(
      "Section “On the hill”: no photo was taken in Lyon yet.",
    );
    expect(plainProblem('section "kit": no picture or film was taken with "R8"', titles)).toBe(
      "Section “kit”: a client gallery's photos name no camera, so “R8” matches none. Take it out of gallery.yaml.",
    );
    expect(plainProblem('section "hill": media.yaml has no items p1, p2', titles)).toBe(
      "Section “On the hill”: the gallery has no photo p1, p2.",
    );
    expect(plainProblem('block "hi": a client gallery links nowhere', titles)).toBe(
      "The words “hi”: a client gallery links nowhere",
    );
    expect(plainProblem("top.covers: odd", titles)).toBe("The cover: odd");
    expect(plainProblem("top.covers: media.yaml has no item p9", titles)).toBe(
      "The cover: the gallery has no photo p9.",
    );
    expect(plainProblem("flow: odd", titles)).toBe("flow: odd");
  });

  test("every problem the page check words today is said in the gallery's words", () => {
    const { issues = [] } = readGalleryPage({
      photos: [],
      page: {
        top: { covers: ["p9"] },
        sections: [
          {
            id: "hill",
            title: "On the hill",
            rule: { items: ["p8"], places: ["Lyon"], camera: ["R8"], what: ["cake"] },
          },
        ],
        blocks: [{ id: "then", type: "note", text: "Then", at: { after: "p7" } }],
      },
    } as never);
    const said = issues.map((line) => plainProblem(line, new Map([["hill", "On the hill"]])));
    // A change of the check's wording shows here: none is passed on as the check words it.
    expect(said).toEqual([
      "The cover: the gallery has no photo p9.",
      "Section “On the hill”: the gallery has no photo p8.",
      "Section “On the hill”: no photo has the what tag “cake” yet. Tag the photos for it in Photos, or change the section on the gallery's Page.",
      "Section “On the hill”: no photo was taken in Lyon yet.",
      "Section “On the hill”: a client gallery's photos name no camera, so “R8” matches none. Take it out of gallery.yaml.",
      "The words “then”: the gallery has no photo p7.",
    ]);
  });
});
