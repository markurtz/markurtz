// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Sending a folder of photos to a client gallery in the private bucket. Nothing about a client enters the repo: the gallery's `gallery.json` is its
 * record, with each photo's fingerprint, and `runs.json` beside it keeps what each run did.
 *
 * Only the photos ticked for the gallery go (ticked.ts). Each new photo gets a grid size, a viewer
 * size and the 600×315 share crop, and its original goes up; a photo (not a film) also gets its
 * two downloads, a 2048-pixel sRGB JPEG and a full-size sRGB JPEG (both keeping an HDR photo's
 * gain map), and its print file, a TIFF of the same name beside it, goes up too. Every file that can be
 * downloaded says only what the site shows as tags: no GPS or camera serial (see make/clean.ts). New
 * photos join a new dated delivery, so a later run adds a delivery. A photo gone from the folder is reported as missing and
 * stays in the gallery until it is removed by name. The two zips for "Download all", one of the
 * Share JPEGs and one of the full-size JPEGs, each with every film's original, are made again
 * whenever their files change, while the folder has every photo.
 *
 * A photo's Lightroom keywords tag it: its Who, What and Scene paths, and its town as where. Its
 * top-level Scene (`Scene > Reception > First dance` is Reception) is its part of the day, a heading
 * on the gallery's timeline; parts come in the order their first photos were taken, and a photo
 * with no Scene stays in the part before it. The folder's optional `gallery.yaml` gives the title,
 * date, place and cover; without one the gallery is titled after the folder and dated by its first
 * photo.
 *
 * @module
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import sharp from "sharp";
import { parse } from "yaml";
import { z } from "zod";
import {
  entryFiles,
  keys,
  SIZES,
  ZIPS,
  type Delivery,
  type Film,
  type Gallery,
  type Photo,
  type Print,
  type Town,
  type Zip,
} from "@markurtz/media-contract/gallery";
import { readGalleryPage } from "@markurtz/content/checks";
import { pageForPhotos } from "@markurtz/content/gallery";
import { levelsOf, publicPaths, tagTop } from "@markurtz/media-contract/tags";
import { GALLERY_ID } from "@markurtz/media-contract/token";
import { TAG_GROUPS, type Outcome } from "@markurtz/media-contract/records";
import { folderTitle } from "../catalog/new.ts";
import { localDir } from "../catalog/records.ts";
import { noFacts, type Facts } from "../meta/facts.ts";
import { kindOf, stemOf } from "../meta/files.ts";
import { Gazetteer } from "../meta/places.ts";
import {
  clientFromEnv,
  readJson,
  readTaggedJson,
  runsKey,
  type Tagged,
  updateJson,
  writeJsonIf,
} from "../shared/client.ts";
import { byOf, checkStop, confirmed, InputError, type Job, stepper } from "../shared/job.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { count, localDay } from "../shared/words.ts";
import { pool } from "../shared/pool.ts";
import { withScratch } from "../shared/run.ts";
import { stoppable, type Storage } from "../storage.ts";
import {
  checkClean,
  cleanFilm,
  cleanOriginal,
  cleanPicture,
  factArgs,
  Refused,
  type Source,
} from "./make/clean.ts";
import { colorOf, leavingColor, siteColor, type Space } from "./make/color.ts";
import { HDR_QUALITY, hasGainMap, isHeic, needsSips, readable, writeCopies } from "./make/image.ts";
import { makeFilm, type Probe } from "./make/video.ts";
import { isLong, layoutOf } from "./gallery-page.ts";
import { readFolder } from "./read.ts";
import type { Upload } from "./record.ts";
import { notePrints, printsOf, type TickedEntry, tickedTest } from "./ticked.ts";
import { run as runProgram } from "../shared/program.ts";
import { isRecord } from "@markurtz/content/guards";
import { readLines } from "../shared/lines.ts";

/** The file a gallery's folder describes itself in. */
export const GALLERY_YAML = "gallery.yaml";
/** The grid size's longest edge, in pixels. */
const THUMB_EDGE = 640;
/** The viewer size's longest edge, in pixels. */
const WEB_EDGE = 2048;
/** The preview crop chat apps show: small and fixed, at the 1.91:1 shape they expect. */
const CROP = { width: 600, height: 315 } as const;
const THUMB_QUALITY = 76;
const WEB_QUALITY = 82;
const CROP_QUALITY = 78;
/** The small download's longest edge, in pixels. */
const SHARE_EDGE = 2048;
const SHARE_QUALITY = 90;
/** The full-size download's JPEG quality: high, for prints from a print shop too. */
const SCREEN_QUALITY = 95;
/** Photos prepared and sent at once. */
const POOL = 4;
/** The largest file one upload can carry (R2's single-upload limit is 5 GiB), with a margin. */
const PUT_LIMIT_GB = 4.9;
const PUT_LIMIT_BYTES = PUT_LIMIT_GB * 1024 ** 3;
/**
 * The most a photo's Share download weighs, for the estimate of its zip: a JPEG 2,048 pixels on
 * its longest edge is far under this at any quality the tool writes.
 */
const SHARE_PHOTO_BYTES = 4 * 1024 ** 2;
/** The largest zip, which goes up in one upload too. */
const ZIP_LIMIT_BYTES = PUT_LIMIT_BYTES;
/**
 * What zip adds per file besides its name (written twice): the local and central headers, zip's
 * time and owner fields, and the zip64 fields a big zip needs; a generous upper bound.
 */
const ZIP_FILE_OVERHEAD = 256;
/** The end records, zip64's included, with a margin. */
const ZIP_END_OVERHEAD = 256;
/** Content types for the originals, by extension. */
const ORIGINAL_TYPES: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".png": "image/png",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
};
/** Pictures sharp can't read and nothing here converts, so they need exporting first. */
const UNSIZED = /\.dng$/i;

/** gallery.yaml: the title, date, place and cover, each optional. Tags come from the photos. */
export const gallerySchema = z.strictObject({
  title: z.string().min(1).optional(),
  place: z.string().min(1).optional(),
  date: z.iso.date().optional(),
  /** The photo on the gallery's card, by file name; the first photo when left out. */
  cover: z.string().optional(),
  // Its page, in the short form every page document uses, its photos named by id: checked whole,
  // against the gallery's photos, before anything goes up (see gallery-page.ts).
  flow: z.enum(["time", "written"]).optional(),
  top: z.string().optional(),
  covers: z.array(z.unknown()).optional(),
  body: z.array(z.unknown()).optional(),
  /** `hidden` leaves the photos no section takes off the page. */
  rest: z.literal("hidden").optional(),
});
export type GalleryYaml = z.infer<typeof gallerySchema>;
/** A gallery's details, its title and date filled in where gallery.yaml leaves them out. */
export type GalleryDetails = Omit<GalleryYaml, "title" | "date"> & { title: string; date: string };

/** A photo's tags in a gallery: its keyword paths by group, and its town. */
export interface ShotTags {
  readonly who?: readonly string[] | undefined;
  readonly what?: readonly string[] | undefined;
  readonly scene?: readonly string[] | undefined;
  readonly where?: string | undefined;
}

/** One photo of the gallery to be: in the folder, or only in the gallery (missing). */
export interface Shot {
  /** Its file name. */
  readonly file: string;
  /** Local wall time, YYYY-MM-DDTHH:MM:SS. */
  readonly taken: string;
  /** Its fingerprint; unknown for a photo sent before galleries kept them. */
  readonly fp?: string | undefined;
  /** Its pixel size, once known. */
  readonly w: number;
  readonly h: number;
  /** A film's copies and length, once known. */
  readonly film?: Film | undefined;
  /** Whether it was exported with HDR, once its sizes are made. */
  readonly hdr?: true | undefined;
  /** Whether its Share download kept the gain map, once made. */
  readonly shareHdr?: true | undefined;
  /** Its print file, once sent. */
  readonly print?: Print | undefined;
  /** Its tags, from its keywords; a missing photo keeps the gallery's. */
  readonly tags?: ShotTags | undefined;
  /** Its town's country code, from its file, to find the town's pin. */
  readonly code?: string | undefined;
  /** Whether its files went up with only the facts the site shows. */
  readonly clean?: true | undefined;
  /** The gallery's photo it was. */
  readonly before?: Photo | undefined;
}

/** A gallery or photo id from text: lowercase, dashes. */
const idOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

/** A photo id from its file name, unique among those taken, and never past the Worker's 64. */
const photoId = (file: string, taken: ReadonlySet<string>): string => {
  const base = idOf(basename(file, extname(file))) || "photo";
  let id = base;
  for (let n = 2; taken.has(id); n++) {
    const suffix = `-${n}`;
    id = `${base.slice(0, 64 - suffix.length).replace(/-+$/, "")}${suffix}`;
  }
  return id;
};

/** A capture time as the gallery keeps it: `YYYY-MM-DDTHH:MM:SS`. */
const wallTime = (taken: string): string => taken.slice(0, 19).replace(" ", "T");

/** What a folder's gallery says of itself without a gallery.yaml: its name and its first day. */
const defaultYaml = (folder: string, shots: readonly Shot[]): GalleryDetails => {
  const first = shots.toSorted((a, b) => a.taken.localeCompare(b.taken))[0] as Shot;
  const title = folderTitle(basename(folder)) || basename(folder);
  return { title, date: first.taken.slice(0, 10) };
};

/**
 * A photo's part of the day: the top level of its most specific Scene. On a tie, the part it would
 * be in stays, else the first by name; undefined for a photo with no Scene.
 */
const sceneTop = (paths: readonly string[] | undefined, current?: string): string | undefined => {
  const depth = Math.max(0, ...(paths ?? []).map((p) => levelsOf(p).length));
  const tops = (paths ?? [])
    .filter((p) => levelsOf(p).length === depth)
    .map(tagTop)
    .filter(Boolean)
    .toSorted((a, b) => a.localeCompare(b));
  return current !== undefined && tops.includes(current) ? current : tops[0];
};

/**
 * The parts of the day, in capture order: a part starts where a photo's Scene (see
 * {@link sceneTop}) differs from the part before it, so a Scene the day comes back to, such as a
 * second round of dancing, is a part of its own. A photo with no Scene stays in the part before
 * it; one before any Scene goes in a part named `title`.
 *
 * @param ordered The photos, in capture order.
 * @param title The name of a part for photos before any Scene.
 * @returns Each part's title, in order (a title can come twice), and each photo's part by file
 *   name, as its place in `titles`.
 */
const partsOf = (
  ordered: readonly Pick<Shot, "file" | "tags">[],
  title: string,
): { titles: string[]; partOf: Map<string, number> } => {
  const titles: string[] = [];
  const partOf = new Map<string, number>();
  for (const shot of ordered) {
    const current = titles.at(-1);
    const top = sceneTop(shot.tags?.scene, current);
    if (current === undefined || (top !== undefined && top !== current)) titles.push(top ?? title);
    partOf.set(shot.file, titles.length - 1);
  }
  return { titles, partOf };
};

/**
 * The ids of a gallery's parts of the day, by their titles: a part keeps the id it had while its
 * title stays, so an address a client keeps still leads to it; a new one gets an id no part had.
 */
const partIdsOf = (
  titles: readonly string[],
  before: readonly { readonly id: string; readonly title: string }[],
): string[] => {
  const had = new Map<string, string[]>();
  for (const part of before) had.set(part.title, [...(had.get(part.title) ?? []), part.id]);
  const taken = new Set(before.map((p) => p.id));
  const ids: string[] = [];
  for (const title of titles) {
    const id = had.get(title)?.shift() ?? photoId(title, taken);
    taken.add(id);
    ids.push(id);
  }
  return ids;
};

/** The folder's gallery.yaml, checked; undefined when it has none. */
const readYaml = (folder: string): GalleryYaml | undefined => {
  const file = join(folder, GALLERY_YAML);
  if (!existsSync(file)) return undefined;
  let raw: unknown;
  try {
    raw = parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new InputError(`${file} can't be read as YAML: ${(error as Error).message}`);
  }
  if (typeof raw === "object" && raw !== null && isLong(raw as Record<string, unknown>))
    throw new InputError(
      `${file} lays its page out the old way: open the gallery in the Site manager's panel and convert it`,
    );
  const checked = gallerySchema.safeParse(raw);
  if (!checked.success)
    throw new InputError(
      `${file}: ${checked.error.issues.map((i) => `${i.path.join(".") || "the file"}: ${i.message}`).join("; ")}`,
    );
  return checked.data;
};

/**
 * The gallery: the shots in capture order, each tagged from its keywords, in its part of the day
 * (see {@link partsOf}) and in its delivery. A shot that was a photo keeps its id
 * and delivery; new shots join a new delivery dated `today`, with ids no photo of the gallery had
 * before (`retired`): a share names its photos by id, so an old share never shows a new photo.
 */
const galleryOf = (
  id: string,
  yaml: GalleryDetails,
  shots: readonly Shot[],
  previous: Gallery | undefined,
  today: string,
  retired: ReadonlySet<string>,
  places: Readonly<Record<string, Town>>,
): Gallery => {
  const ordered = shots.toSorted(
    (a, b) =>
      a.taken.localeCompare(b.taken) || a.file.localeCompare(b.file, "en", { numeric: true }),
  );
  const { titles, partOf } = partsOf(ordered, yaml.title);
  const partIds = partIdsOf(titles, previous?.parts ?? []);
  const parts = titles.map((title, i) => ({ id: partIds[i] as string, title }));

  const deliveries: Delivery[] = [...(previous?.deliveries ?? [])];
  const newDelivery = String(Math.max(0, ...deliveries.map((d) => Number(d.id) || 0)) + 1);
  if (ordered.some((s) => !s.before)) deliveries.push({ id: newDelivery, date: today });
  const ids = new Set([...retired, ...ordered.flatMap((s) => (s.before ? [s.before.id] : []))]);
  const photos: Photo[] = ordered.map((shot) => {
    let pid = shot.before?.id;
    if (pid === undefined) {
      pid = photoId(shot.file, ids);
      ids.add(pid);
    }
    const t = shot.tags ?? {};
    return Object.assign(
      {
        id: pid,
        taken: shot.taken,
        w: shot.w,
        h: shot.h,
        part: partIds[partOf.get(shot.file) as number] as string,
        delivery: shot.before?.delivery ?? newDelivery,
        file: shot.file,
      },
      shot.fp ? { fp: shot.fp } : {},
      shot.film ? { film: shot.film } : {},
      shot.hdr ? { hdr: true as const } : {},
      shot.shareHdr ? { shareHdr: true as const } : {},
      shot.print ? { print: shot.print } : {},
      shot.clean ? { clean: true as const } : {},
      ...TAG_GROUPS.map((g) => (t[g]?.length ? { [g]: [...(t[g] ?? [])] } : {})),
      t.where ? { where: t.where } : {},
    );
  });
  const coverFile = yaml.cover ?? (ordered[0] as Shot).file;
  // By name whatever its case, as the photos themselves are matched.
  const cover = photos.find((p) => p.file.toLowerCase() === coverFile.toLowerCase());
  if (!cover)
    throw new InputError(
      `${GALLERY_YAML}: the cover ${yaml.cover} isn't among the gallery's photos: a cover is a photo in the folder that is ticked to go`,
    );
  const read = layoutOf(yaml);
  if (read.problems) throw new InputError(`${GALLERY_YAML}: ${read.problems.join("; ")}`);
  const { top, intro, flow, sections, blocks, rest } = read.layout;
  // gallery.json holds only what the page says past its defaults; one that says nothing is no
  // page: the gallery shows its parts of the day.
  const page = Object.assign(
    {},
    top && { top },
    intro !== undefined && { intro },
    flow !== "time" && { flow },
    sections.length > 0 && { sections },
    blocks.length > 0 && { blocks },
    rest && { rest },
  );
  const said = Object.keys(page).length > 0;
  const towns = new Set(photos.flatMap((p) => (p.where ? [p.where] : [])));
  const pins = Object.fromEntries(Object.entries(places).filter(([town]) => towns.has(town)));
  return Object.assign(
    { id, title: yaml.title },
    yaml.place ? { place: yaml.place } : {},
    {
      date: yaml.date,
      cover: cover.id,
      parts,
      deliveries: deliveries.filter((d) => photos.some((p) => p.delivery === d.id)),
      photos,
    },
    said ? { page } : {},
    Object.keys(pins).length ? { places: pins } : {},
  );
};

/**
 * The pins of the towns a gallery's photos were taken in, for its map: each town's center, never
 * a photo's own spot, and its country. A town is looked up in the country its photos give, so
 * two towns of one name don't swap; a town only kept photos name keeps the pin it had. A town the
 * gazetteer doesn't know gets no pin.
 *
 * @param had The gallery's towns as last sent.
 */
const pinsOf = async (
  places: Gazetteer,
  shots: readonly Shot[],
  had: Readonly<Record<string, Town>> = {},
): Promise<Record<string, Town>> => {
  const code = new Map<string, string | undefined>();
  for (const s of shots) {
    const town = s.tags?.where;
    if (town && (!code.has(town) || s.code)) code.set(town, code.get(town) ?? s.code);
  }
  const found = await Promise.all(
    [...code].map(async ([town, cc]): Promise<[string, Town] | undefined> => {
      if (!cc && had[town]) return [town, had[town]];
      const at = await places.named(cc ? `${town},${cc}` : town);
      return at?.at
        ? [
            town,
            { pin: [at.at.lat, at.at.lon] as const, ...(at.country && { country: at.country }) },
          ]
        : undefined;
    }),
  );
  return Object.fromEntries(found.filter((f) => f !== undefined));
};

/**
 * A page problem in a client gallery's words: a section by its title, a photo as a photo, and what
 * to do about it. A line it doesn't know stays as it is.
 */
const plainProblem = (line: string, titles: ReadonlyMap<string, string>): string => {
  const named = /^(section|block) "([^"]+)": (.*)$/u.exec(line);
  const cover = /^top\.covers: (.*)$/u.exec(line);
  if (!named && !cover) return line;
  const [, what, id = "", said = ""] = named ?? [];
  const rest = cover?.[1] ?? said;
  const who = cover
    ? "The cover"
    : what === "section"
      ? `Section “${titles.get(id) ?? id}”`
      : `The words “${id}”`;
  const tag = /^no picture or film has the (\w+) tag "(.*)"$/u.exec(rest);
  if (tag)
    return `${who}: no photo has the ${tag[1]} tag “${tag[2]}” yet. Tag the photos for it in Photos, or change the section on the gallery's Page.`;
  const place = /^no picture or film was taken in "(.*)"$/u.exec(rest);
  if (place) return `${who}: no photo was taken in ${place[1]} yet.`;
  const camera = /^no picture or film was taken with "(.*)"$/u.exec(rest);
  if (camera)
    return `${who}: a client gallery's photos name no camera, so “${camera[1]}” matches none. Take it out of gallery.yaml.`;
  // A gallery has no media.yaml: its photos are the gallery's own.
  const missing = /^(?:media\.yaml|the gallery|gallery) has no (?:items?|photos?) (.*)$/u.exec(
    rest,
  );
  if (missing) return `${who}: the gallery has no photo ${missing[1]}.`;
  return `${who}: ${rest}`;
};

/** A page's sections' titles, by id. */
const titlesOf = (page: unknown): Map<string, string> =>
  new Map(
    ((page as { sections?: { id: string; title?: string }[] } | undefined)?.sections ?? []).flatMap(
      (s) => (s.title ? [[s.id, s.title] as const] : []),
    ),
  );

/** A gallery's page document, checked against its photos: why it can't go, when it can't. */
const pageProblems = (gallery: Gallery): string[] =>
  gallery.page === undefined ? [] : (readGalleryPage(gallery).issues ?? []);

/**
 * A gallery after its photos' times or Scenes changed in the cloud: its photos back in capture
 * order and its parts of the day made again from their Scenes, as a run would make them.
 */
export const resorted = (gallery: Gallery): Gallery => {
  const photos = gallery.photos.toSorted(
    (a, b) =>
      a.taken.localeCompare(b.taken) || a.file.localeCompare(b.file, "en", { numeric: true }),
  );
  const { titles, partOf } = partsOf(
    photos.map((p) => ({ file: p.file, tags: p.scene ? { scene: p.scene } : {} })),
    gallery.title,
  );
  const partIds = partIdsOf(titles, gallery.parts);
  const placed: Photo[] = [];
  for (const p of photos)
    placed.push({ ...p, part: partIds[partOf.get(p.file) as number] as string });
  return {
    ...gallery,
    parts: titles.map((title, i) => ({ id: partIds[i] as string, title })),
    photos: placed,
  };
};

/** One file's place in a gallery run. */
export interface GalleryStep {
  readonly outcome: Outcome;
  /** The file in the folder; none when it is missing. */
  readonly upload?: Upload;
  /** The gallery's photo it was; none when it is new. */
  readonly before?: Photo;
}

/**
 * What a run does to each file. Each gallery photo is matched once: by name and fingerprint first
 * (same), then by fingerprint alone (renamed), then by name alone (re-edited), else the file is
 * new, a name's case never counting (`a.JPG` is `a.jpg`); so two files with the same pixels keep their own photos, and a new photo under a renamed
 * photo's old name doesn't take its id. A photo sent before fingerprints were kept is sent again
 * (re-edited), as its pixels can't be compared. A same photo whose files are not all in the bucket
 * is repaired, as is every same or renamed photo when the run is forced; a gallery photo the
 * folder lacks is missing.
 */
export const galleryDiff = (
  uploads: readonly Upload[],
  previous: Gallery | undefined,
  hosted: ReadonlySet<string>,
  force = false,
): GalleryStep[] => {
  const photos = previous?.photos ?? [];
  const used = new Set<string>();
  const matched = new Map<Upload, Photo>();
  const by = (key: (p: Photo) => string | undefined): Map<string, Photo[]> => {
    const m = new Map<string, Photo[]>();
    for (const p of photos) {
      const k = key(p);
      if (k !== undefined) m.set(k, [...(m.get(k) ?? []), p]);
    }
    return m;
  };
  const rounds: [Map<string, Photo[]>, (u: Upload) => string][] = [
    [
      by((p) => (p.fp === undefined ? undefined : `${p.file.toLowerCase()}\n${p.fp}`)),
      (u) => `${u.name.toLowerCase()}\n${u.fingerprint}`,
    ],
    [by((p) => p.fp), (u) => u.fingerprint],
    [by((p) => p.file.toLowerCase()), (u) => u.name.toLowerCase()],
  ];
  for (const [index, keyOf] of rounds)
    for (const u of uploads) {
      if (matched.has(u)) continue;
      const before = index.get(keyOf(u))?.find((p) => !used.has(p.id));
      if (!before) continue;
      used.add(before.id);
      matched.set(u, before);
    }
  const steps: GalleryStep[] = uploads.map((u) => {
    const before = matched.get(u);
    if (!before) return { outcome: "new", upload: u };
    if (before.fp !== u.fingerprint) return { outcome: "re-edited", upload: u, before };
    const whole = entryFiles((previous as Gallery).id, before).every((k) => hosted.has(k));
    // A photo sent before HDR copies were made, or now exported without HDR, is made again; so is
    // an HDR photo whose Share download was made without its gain map, one whose print file came,
    // went or changed, or one sent with its GPS and camera serial.
    const hdr = (u.hdr === true) === (before.hdr === true);
    const share = (u.hdr === true) === (before.shareHdr === true);
    const print = isDeepStrictEqual(printOf(u), before.print);
    if (force || !whole || !hdr || !share || !print || before.clean !== true)
      return { outcome: "repaired", upload: u, before };
    return { outcome: before.file === u.name ? "same" : "renamed", upload: u, before };
  });
  for (const p of photos) if (!used.has(p.id)) steps.push({ outcome: "missing", before: p });
  return steps;
};

/** A file's print file as its gallery entry keeps it; none for a film. */
const printOf = (u: Pick<Upload, "kind" | "print">): Print | undefined =>
  u.kind === "image" && u.print !== undefined
    ? { file: basename(u.print), bytes: statSync(u.print).size }
    : undefined;

/**
 * Whether a repaired photo's file in one of the zips is out of date: it had no such download yet,
 * its HDR came or went, which changes both downloads, its Share download is made again to keep the
 * gain map, or it went up with its GPS and camera serial.
 */
const zipStale = (
  gallery: string,
  before: Photo,
  u: Pick<Upload, "hdr">,
  hosted: ReadonlySet<string>,
  zip: Zip,
): boolean =>
  before.clean !== true ||
  (!before.film &&
    (!hosted.has(keys[zip](gallery, before.id)) ||
      (u.hdr === true) !== (before.hdr === true) ||
      (zip === "share" && (u.hdr === true) !== (before.shareHdr === true))));

/** Whether an outcome sends the photo's files. */
const sends = (o: Outcome): boolean => o === "new" || o === "re-edited" || o === "repaired";

/**
 * Why a file of the folder stays out of a client gallery, or nothing for one that goes: the one
 * list sync and the app's statuses both keep to.
 */
export const galleryKeeps = (u: Upload, ticked = true): string | undefined => {
  if (u.kind !== "image" && u.kind !== "video")
    return "a client gallery takes pictures and films only, so it stays";
  if (UNSIZED.test(u.name)) return "export it as a JPEG to send it";
  // Its clean original is written by exiftool, which refuses a file that isn't what its name says.
  if (u.kind === "image" && needsSips(u.name) && !isHeic(u.file))
    return "it is named as a HEIC but isn't one inside: rename it to what it is (most often .jpg) to send it";
  // A HEIC is turned into a JPEG by the Mac's sips, as an album's is; nothing else here can.
  if (u.kind === "image" && needsSips(u.name) && process.platform !== "darwin")
    return "it is HEIC, which only a Mac can convert: send it from your Mac, or export it as a JPEG";
  if (!u.facts.taken) return "it has no capture time; set one first";
  if (!ticked) return "it isn't ticked for the gallery";
  if (statSync(u.file).size > PUT_LIMIT_BYTES)
    return `it is over ${PUT_LIMIT_GB} GB, too big for one upload, so it stays; export a smaller copy to send it`;
  return undefined;
};

/** What sending an entry learns: its pixel size, and a film's copies and length. */
export interface Sent {
  readonly w: number;
  readonly h: number;
  readonly film?: Film;
  /** Set when its viewer size has an HDR copy. */
  readonly hdr?: true | undefined;
  /** Set when its Share download kept the gain map. */
  readonly shareHdr?: true | undefined;
  /** Its print file, when it has one. */
  readonly print?: Print | undefined;
  /** Its files went up with only the facts the site shows. */
  readonly clean: true;
}

/**
 * Makes one of a photo's downloads: an sRGB JPEG, upright, with the facts the site shows of its
 * export.
 *
 * @param edge Its longest edge; none for full size.
 * @param hdr Keep the export's gain map, as an HDR photo's Share and Screen downloads do.
 * @throws When the gain map didn't survive.
 */
const makeDownload = async (
  tool: ExifTool,
  u: Source,
  out: string,
  {
    edge,
    hdr = false,
    pixels,
  }: {
    readonly edge?: number;
    readonly hdr?: boolean;
    /** The file its pixels are read from, when the export itself can't be read (a HEIC's JPEG). */
    readonly pixels?: string;
  },
): Promise<void> => {
  const { file } = u;
  const turned = sharp(pixels ?? file).autoOrient();
  const sized = edge
    ? turned.resize(edge, edge, { fit: "inside", withoutEnlargement: true })
    : turned;
  const colored = leavingColor(sized);
  await (hdr ? colored.keepGainMap() : colored)
    // Baseline, not progressive: some print shops' and older apps' readers want it.
    .jpeg({ quality: edge ? SHARE_QUALITY : SCREEN_QUALITY })
    .toFile(out);
  await writeCopies(tool, file, factArgs(u), [out]);
  if (hdr && !(await hasGainMap(out)))
    throw new Error(`the ${edge ? "Share" : "full-size"} download of ${file} lost its gain map`);
  await checkClean(tool, file, out);
};

/**
 * Makes an entry's three sizes and puts them, with its original, in the bucket: a photo's from
 * the photo, a film's from its poster frame, after its 1080p (and 4K) copies. A photo gets its two
 * downloads too, and its print file. Its original and print file keep their pixels as they are,
 * with only the facts the site shows. An HDR photo (a JPEG with a gain map) gets
 * HDR copies of its grid and viewer sizes too, and both its downloads keep the gain map. The grid and
 * viewer sizes keep the photo's profile, Display P3 at most; the share crop is sRGB.
 */
const sendPhoto = (
  tool: ExifTool,
  storage: Storage,
  gallery: string,
  photo: string,
  u: Pick<Upload, "file" | "kind" | "probe" | "hdr" | "print" | "facts" | "info">,
  how: SendHow,
): Promise<Sent> =>
  withScratch("manage-gallery", (dir) => sendPhotoIn(tool, storage, gallery, photo, u, dir, how));

/** How a photo is sent. */
export interface SendHow {
  /** Stops a film's encode in flight when the run is stopped. */
  readonly signal?: AbortSignal | undefined;
  /**
   * A folder its downloads are kept in once they are up, for "Download all"'s zips to take as
   * they are (see {@link keptFile}); left out, they go with the scratch folder.
   */
  readonly keep?: string | undefined;
}

/** A download a send kept for the zips: a photo's Share or full-size JPEG, or a film as it went up. */
const keptFile = (dir: string, photo: string, zip: Zip | "film"): string =>
  join(dir, `${photo}.${zip}`);

/** {@link sendPhoto}, with a film's copies made in a scratch folder the caller deletes. */
const sendPhotoIn = async (
  tool: ExifTool,
  storage: Storage,
  gallery: string,
  photo: string,
  u: Pick<Upload, "file" | "kind" | "probe" | "hdr" | "print" | "facts" | "info">,
  dir: string,
  { signal, keep }: SendHow,
): Promise<Sent> => {
  const { file } = u;
  let film: (Film & { w: number; h: number }) | undefined;
  // A HEIC's pixels are read from a JPEG of it; its original goes up as it is.
  const pixels = u.kind === "image" ? await readable(file, dir, process.platform, signal) : file;
  let still = pixels;
  if (u.kind === "video") {
    const made = await makeFilm(file, u.probe as Probe, dir, signal);
    for (const c of made.copies)
      // oxlint-disable-next-line no-await-in-loop -- one film's copies go up in turn
      await storage.put(keys.film(gallery, photo, c.copy), { path: c.file }, "video/mp4");
    film = {
      copies: made.copies.map((c) => c.copy),
      duration: made.duration,
      w: made.width,
      h: made.height,
    };
    still = made.poster;
  }
  const image = sharp(still).rotate();
  const space: Space = (await colorOf(still)).space === "wide" ? "wide" : "srgb";
  const [thumb, web, crop] = await Promise.all([
    siteColor(
      image.clone().resize(THUMB_EDGE, THUMB_EDGE, { fit: "inside", withoutEnlargement: true }),
      space,
    )
      .webp({ quality: THUMB_QUALITY })
      .toBuffer(),
    siteColor(
      image.clone().resize(WEB_EDGE, WEB_EDGE, { fit: "inside", withoutEnlargement: true }),
      space,
    )
      .webp({ quality: WEB_QUALITY })
      .toBuffer({ resolveWithObject: true }),
    leavingColor(
      image.clone().resize(CROP.width, CROP.height, { fit: "cover", position: "attention" }),
    )
      .jpeg({ quality: CROP_QUALITY, mozjpeg: true })
      .toBuffer(),
  ]);
  await storage.put(keys.size(gallery, "thumb", photo), thumb, SIZES.thumb.type);
  await storage.put(keys.size(gallery, "web", photo), web.data, SIZES.web.type);
  await storage.put(keys.size(gallery, "crop", photo), crop, SIZES.crop.type);
  const hdr = u.kind === "image" && u.hdr === true;
  /** One HDR copy of the photo, as a gain-map JPEG no longer on its long side than `edge`. */
  const hdrCopy = async (edge: number): Promise<Buffer> =>
    siteColor(
      sharp(file).autoOrient().resize(edge, edge, { fit: "inside", withoutEnlargement: true }),
      space,
    )
      .keepGainMap()
      .jpeg({ quality: HDR_QUALITY })
      .toBuffer();
  if (hdr) {
    await storage.put(keys.hdr(gallery, photo), await hdrCopy(WEB_EDGE), "image/jpeg");
    await storage.put(keys.hdrThumb(gallery, photo), await hdrCopy(THUMB_EDGE), "image/jpeg");
  }
  if (u.kind === "image") {
    const share = join(dir, "share.jpg");
    const screen = join(dir, "screen.jpg");
    await makeDownload(tool, u, share, { edge: SHARE_EDGE, hdr, pixels });
    await makeDownload(tool, u, screen, { hdr, pixels });
    await storage.put(keys.share(gallery, photo), { path: share }, "image/jpeg");
    await storage.put(keys.screen(gallery, photo), { path: screen }, "image/jpeg");
    if (keep) {
      renameSync(share, keptFile(keep, photo, "share"));
      renameSync(screen, keptFile(keep, photo, "screen"));
    }
    if (u.print) {
      const print = join(dir, "print.tif");
      await cleanPicture(tool, u, u.print, print);
      await storage.put(keys.print(gallery, photo), { path: print }, "image/tiff");
    }
  }
  const original = join(dir, `original${extname(file).toLowerCase()}`);
  await cleanOriginal(tool, u, original, signal);
  await storage.put(
    keys.original(gallery, photo),
    { path: original },
    ORIGINAL_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
  );
  if (film && keep) renameSync(original, keptFile(keep, photo, "film"));
  if (film)
    return {
      w: film.w,
      h: film.h,
      film: { copies: film.copies, duration: film.duration },
      hdr: undefined,
      shareHdr: undefined,
      print: undefined,
      clean: true,
    };
  const meta = await sharp(pixels).metadata();
  const sideways = (meta.orientation ?? 1) >= 5;
  return {
    w: (sideways ? meta.height : meta.width) as number,
    h: (sideways ? meta.width : meta.height) as number,
    // Always said, so a photo now exported without HDR, or its print file, loses what it had.
    hdr: hdr ? true : undefined,
    shareHdr: hdr ? true : undefined,
    print: printOf(u),
    clean: true,
  };
};

/** A photo's facts as its gallery entry keeps them: its time, town and tags. */
const entryFacts = (p: Photo): Facts => ({
  ...noFacts(),
  ...(p.taken ? { taken: p.taken.replace("T", " ") } : {}),
  ...(p.where ? { town: p.where } : {}),
  who: [...(p.who ?? [])],
  what: [...(p.what ?? [])],
  scene: [...(p.scene ?? [])],
});

/**
 * Whether a photo gone from its folder needs its hosted files made again ({@link cleanHosted}):
 * it went up with its GPS and camera serial, or it is HDR and its Share download lost the gain map.
 */
const redo = (p: Photo): boolean => p.clean !== true || (p.hdr === true && p.shareHdr !== true);

/** What a photo gone from its folder has on the host once {@link cleanHosted} is done with it. */
export interface Hosted {
  /** Its original and its downloads are there, clean. */
  readonly downloads: boolean;
  /** Its print file is there, clean. */
  readonly print: boolean;
}

/**
 * Cleans the hosted files of a photo whose file is gone from its folder, so none keeps GPS or a
 * camera serial: its original and print file get their metadata cleared and its downloads are
 * made again from its original, each with the facts its gallery entry keeps. Its grid, viewer and
 * crop sizes, and a film's copies, never had any. A photo whose original isn't there, or whose
 * files can't be made clean, loses its downloads.
 *
 * @returns What it has on the host now: its downloads (none when they were deleted), and its print
 *   file (none when the host had none, though its entry named one).
 */
const cleanHosted = async (
  tool: ExifTool,
  storage: Storage,
  gallery: string,
  p: Photo,
  dir: string,
): Promise<Hosted> => {
  const ext = extname(p.file).toLowerCase();
  // Saved straight to disk: a film's original can be gigabytes.
  const fetched = async (key: string, name: string): Promise<string | undefined> => {
    const file = join(dir, name);
    return (await storage.save(key, file)) ? file : undefined;
  };
  const file = await fetched(keys.original(gallery, p.id), `hosted${ext}`);
  const downloads = [
    keys.share(gallery, p.id),
    keys.screen(gallery, p.id),
    keys.print(gallery, p.id),
  ];
  if (!file) {
    await pool(downloads, POOL, (k) => storage.delete(k));
    return { downloads: false, print: false };
  }
  const u: Source = {
    file,
    kind: p.film ? "video" : "image",
    facts: entryFacts(p),
    info: undefined,
  };
  const original = join(dir, `original${ext}`);
  const share = join(dir, "share.jpg");
  const screen = join(dir, "screen.jpg");
  const print = join(dir, "print.tif");
  let hostedPrint: string | undefined;
  try {
    await cleanOriginal(tool, u, original);
    if (!p.film) {
      await makeDownload(tool, u, share, { edge: SHARE_EDGE, hdr: p.hdr === true });
      await makeDownload(tool, u, screen, { hdr: p.hdr === true });
      hostedPrint = p.print && (await fetched(keys.print(gallery, p.id), "hosted.tif"));
      if (hostedPrint) await cleanPicture(tool, u, hostedPrint, print);
    }
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    // Its file isn't here to export again: it can't be downloaded until it is.
    await pool([keys.original(gallery, p.id), ...downloads], POOL, (k) => storage.delete(k));
    return { downloads: false, print: false };
  }
  await storage.put(
    keys.original(gallery, p.id),
    { path: original },
    ORIGINAL_TYPES[ext] ?? "application/octet-stream",
  );
  if (p.film) return { downloads: true, print: false };
  await storage.put(keys.share(gallery, p.id), { path: share }, "image/jpeg");
  await storage.put(keys.screen(gallery, p.id), { path: screen }, "image/jpeg");
  if (hostedPrint) await storage.put(keys.print(gallery, p.id), { path: print }, "image/tiff");
  return { downloads: true, print: hostedPrint !== undefined };
};

/** Where a zip's files come from without being made again. */
export interface ZipSource {
  readonly storage: Storage;
  readonly gallery: string;
  /** Each upload's photo id in the gallery, by its file name. */
  readonly ids: ReadonlyMap<string, string>;
  /** The folder this send kept its downloads in (see {@link keptFile}). */
  readonly kept?: string | undefined;
  /** Stopped between files, and in a film's copy. */
  readonly job: Job;
}

/** Puts a file under another name without reading it through, where the disk allows. */
const sameFile = async (from: string, to: string): Promise<void> => {
  try {
    linkSync(from, to);
  } catch {
    await copyFile(from, to);
  }
};

/**
 * The files one of the "Download all" zips holds: each photo's Share or full-size download under
 * its export's name as a JPEG (the Share one marked `-2048`, as it downloads alone), and each
 * film, as it goes up as its original. A file this send made, or one already on the host, is
 * taken as it is; only one that is neither is made again, in the scratch folder.
 */
const zipFiles = async (
  tool: ExifTool,
  uploads: readonly Pick<Upload, "file" | "name" | "kind" | "hdr" | "facts" | "info">[],
  dir: string,
  zip: Zip,
  from: ZipSource,
): Promise<string[]> => {
  const { job } = from;
  /** The file as the send kept it, else as the host has it, under its name in the zip. */
  const ready = async (name: string, out: string, kind: Zip | "film"): Promise<boolean> => {
    // Every file sent is a photo of the gallery by then, so it has an id.
    const id = from.ids.get(name) as string;
    const kept = from.kept === undefined ? undefined : keptFile(from.kept, id, kind);
    if (kept !== undefined && existsSync(kept)) {
      await sameFile(kept, out);
      return true;
    }
    const key = kind === "film" ? keys.original(from.gallery, id) : keys[kind](from.gallery, id);
    return from.storage.save(key, out);
  };
  const files: string[] = [];
  /* oxlint-disable no-await-in-loop -- one file at a time: a full-size picture is made in memory */
  for (const u of uploads) {
    checkStop(job);
    if (u.kind !== "image") {
      const out = join(dir, u.name);
      if (!(await ready(u.name, out, "film"))) await cleanFilm(tool, u, out, job.signal);
      files.push(out);
      continue;
    }
    // One folder's files of one name are one photo, so no two take one name here.
    const name = `${stemOf(u.name)}${zip === "share" ? `-${SHARE_EDGE}` : ""}.jpg`;
    const out = join(dir, name);
    const edge = zip === "share" ? { edge: SHARE_EDGE } : {};
    if (!(await ready(u.name, out, zip)))
      await makeDownload(tool, u, out, { ...edge, hdr: u.hdr === true });
    files.push(out);
  }
  /* oxlint-enable no-await-in-loop */
  return files;
};

/** An upper bound on the size of the uncompressed zip of these files, without making it. */
const zipBytes = (files: readonly string[]): number =>
  files.reduce(
    (n, f) => n + statSync(f).size + ZIP_FILE_OVERHEAD + 2 * Buffer.byteLength(basename(f)),
    ZIP_END_OVERHEAD,
  );

/**
 * Zips files, uncompressed (photos don't compress), flat. zip runs beside the server, never in it,
 * and reads the names from its input, so a gallery of any size fits and Stop cuts it off.
 */
const zipUp = async (
  file: string,
  files: readonly string[],
  signal?: AbortSignal,
): Promise<void> => {
  await runProgram("zip", ["-0", "-j", "-q", file, "-@"], {
    signal,
    input: `${files.join("\n")}\n`,
  });
};

/**
 * Zips the files, uncompressed (photos don't compress), and puts it up as one of "Download all"'s
 * zips.
 *
 * @param signal Stops the zip in flight when the run is stopped.
 * @returns Whether it went up; a zip over the single-upload limit doesn't.
 */
const sendZip = async (
  storage: Storage,
  gallery: string,
  files: readonly string[],
  zip: Zip,
  signal: AbortSignal | undefined,
): Promise<boolean> => {
  const dir = mkdtempSync(join(tmpdir(), "gallery-zip-"));
  try {
    const file = join(dir, `${gallery}.zip`);
    await zipUp(file, files, signal);
    if (statSync(file).size > ZIP_LIMIT_BYTES) return false;
    await storage.put(keys.zip(gallery, zip), { path: file }, "application/zip");
    return true;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** One photo a send put up, as its journal keeps it until the gallery's page is written. */
interface SentLine {
  readonly photo: string;
  readonly fp: string;
  readonly sent: Sent;
}

/**
 * Where a send keeps the photos it has put up until the gallery's page is written, on this
 * machine, by host and gallery: a send that stops or fails leaves it, and the next takes each
 * photo in it as sent, so a big gallery never starts again from its first photo.
 */
const sentFile = (host: string, gallery: string): string =>
  join(
    localDir(),
    "sync",
    `gallery-${createHash("sha256").update(`${host}\n${gallery}`).digest("hex").slice(0, 24)}.jsonl`,
  );

/** The photos a journal holds, by id and fingerprint; one whose line was cut short is sent again. */
const readSent = (file: string): Map<string, Sent> =>
  new Map(
    readLines(file, (line): [string, Sent] | undefined => {
      if (!isRecord(line)) return undefined;
      const { photo, fp, sent } = line as unknown as SentLine;
      // What a photo no longer has is always said, as a send says it.
      return [
        `${photo}\n${fp}`,
        { hdr: undefined, shareHdr: undefined, print: undefined, ...sent },
      ];
    }),
  );

/** A run as runs.json keeps it. */
export interface GalleryRun {
  readonly at: string;
  readonly command: string;
  readonly counts: Partial<Record<Outcome, number>>;
  readonly files: Record<string, Outcome>;
  /** The ids of the photos it took out, which no later photo gets. */
  readonly retired?: readonly string[];
  /**
   * The "Download all" zips that came out over the one-upload limit: not made again until the
   * gallery's photos change.
   */
  readonly tooBig?: readonly Zip[];
  /** The files it sent or cleaned name no spot inside a town; a run from before that rule may have. */
  readonly noSpot?: true;
}

/** Every id the gallery's runs took out. */
const retiredOf = (runs: readonly GalleryRun[]): Set<string> =>
  new Set(runs.flatMap((r) => r.retired ?? []));

/**
 * Whether a photo's hosted files may name a spot inside its town: they were last made, by a send
 * or by cleaning them on the host once its file was gone, before runs left the spot out.
 *
 * @param runs The gallery's runs, newest first.
 */
export const mayNameSpot = (runs: readonly GalleryRun[], file: string): boolean =>
  runs.find((r) => {
    const did = r.files[file];
    return did !== undefined && (sends(did) || (did === "missing" && r.noSpot === true));
  })?.noSpot !== true;

/**
 * The gallery as a run compares the folder with it: a photo whose hosted files may name a spot
 * inside its town isn't clean when its own file names one, so it goes again, or when its file is
 * gone, so it is cleaned on the host.
 */
const withSpotsUnclean = (
  previous: Gallery | undefined,
  uploads: readonly Upload[],
  runs: readonly GalleryRun[],
): Gallery | undefined => {
  if (!previous) return previous;
  const here = new Map(uploads.map((u) => [u.name.toLowerCase(), u]));
  const spotted = (p: Photo): boolean => {
    const u = here.get(p.file.toLowerCase());
    return (!u || Boolean(u.facts.location)) && mayNameSpot(runs, p.file);
  };
  return {
    ...previous,
    photos: previous.photos.map((p) => {
      if (!spotted(p)) return p;
      const { clean: _, ...unclean } = p;
      return unclean;
    }),
  };
};

/** What a run will do to a client gallery, worked out and sent nothing. */
export interface GalleryPlan {
  readonly kind: "gallery";
  readonly path: string;
  readonly id: string;
  /** How many of the folder's photos and films are ticked to go, of how many. */
  readonly ticked: { readonly ticked: number; readonly of: number };
  /** The folder its photos are in. */
  readonly folder: string;
  /** The bucket, and whether it is dev's. */
  readonly host: string;
  readonly dev: boolean;
  readonly steps: readonly {
    readonly outcome: Outcome;
    readonly name: string;
    readonly was?: string;
  }[];
  readonly counts: Partial<Record<Outcome, number>>;
  /** Each file that doesn't go, and why. */
  readonly kept: readonly string[];
  /** Whether gallery.yaml or the photos' tags change its details. */
  readonly details: boolean;
  /** Whether it makes its "Download all" zip. */
  readonly zip: boolean;
  /** Whether the run has anything to do. */
  readonly todo: boolean;
  /** What sending needs. */
  readonly gallerySteps: readonly GalleryStep[];
  readonly uploads: readonly Upload[];
  readonly shots: readonly Shot[];
  readonly yaml: GalleryDetails | undefined;
  /** The pins of its photos' towns. */
  readonly places: Readonly<Record<string, Town>>;
  readonly previous: Gallery | undefined;
  /** The tag of the gallery.json version read, so Send writes over that one only. */
  readonly previousTag?: string;
  readonly runs: readonly GalleryRun[];
  readonly hosted: readonly string[];
  /** Whether each "Download all" zip, by its own estimate, fits one upload. */
  readonly zipFits: Readonly<Record<Zip, boolean>>;
  /** Every photo is sent again, whatever an earlier run that stopped had sent. */
  readonly forced: boolean;
}

/** What sending a gallery did. */
export interface GalleryResult {
  readonly path: string;
  readonly counts: Partial<Record<Outcome, number>>;
  /** How many photos went up. */
  readonly sent: number;
  readonly written: boolean;
  /** Why "Download all" goes photo by photo, if it does. */
  readonly zipNote?: "missing" | "too big";
  /**
   * The photos gone from the folder whose downloads were taken off the host: their files there
   * couldn't be made clean, so they show but can't be downloaded until they are sent again.
   */
  readonly lost?: readonly string[];
}

/** A gallery's first ticked list: the photos it has. */
const seedOf = (gallery: Gallery | undefined) => (): TickedEntry[] =>
  (gallery?.photos ?? []).map((p) =>
    Object.assign(p.fp ? { fingerprint: p.fp } : {}, { name: p.file }),
  );

/**
 * An estimate of a "Download all" zip's size, by its kind: the full-size one by its source files,
 * the Share one by its films as they are and a small JPEG for each photo.
 */
const zipEstimate = (uploads: readonly Pick<Upload, "file" | "kind">[], zip: Zip): number =>
  zip === "screen"
    ? zipBytes(uploads.map((u) => u.file))
    : zipBytes(uploads.filter((u) => u.kind !== "image").map((u) => u.file)) +
      uploads
        .filter((u) => u.kind === "image")
        .reduce(
          (n, u) =>
            n +
            Math.min(statSync(u.file).size, SHARE_PHOTO_BYTES) +
            ZIP_FILE_OVERHEAD +
            2 * Buffer.byteLength(basename(u.file)),
          0,
        );

/**
 * Works out what sending a folder's photos to a client gallery will do, sending nothing. The
 * photos ticked for it go.
 *
 * @param path The gallery's page path, `studio/clients/<name>`.
 * @param job `dev` for the dev bucket.
 */
export const planGallery = async (
  tool: ExifTool,
  files: readonly string[],
  path: string,
  input: { readonly force?: boolean | undefined },
  job: Job = {},
): Promise<GalleryPlan> => {
  const id = path.slice(path.lastIndexOf("/") + 1);
  if (!GALLERY_ID.test(id))
    throw new InputError(`${id}: a gallery's name is lowercase letters, digits and dashes`);
  // A gallery's photos are matched by file name, and its gallery.yaml sits beside them, so they
  // come from one folder: two subfolders' p1.jpg would be one photo.
  const folders = [...new Set(files.map((f) => dirname(f)))];
  if (folders.length > 1)
    throw new InputError(
      `a client gallery is sent from one folder, with no subfolders; these files are in ${count(folders.length, "folder")}: ${folders.map((f) => f).join(", ")}`,
    );
  const folder = folders[0] as string;
  const client = job.client ?? clientFromEnv(job.dev === true);
  const { storage } = client;
  const page = await readTaggedJson<Gallery>(storage, keys.gallery(id));
  const previous = page.value;
  const gazetteer = new Gazetteer(tool);
  const read = await readFolder(
    { tool, places: gazetteer },
    files.filter((f) => basename(f) !== GALLERY_YAML),
  );
  // A gallery with no list yet starts with the photos it has.
  const ticked = tickedTest(
    path,
    seedOf(previous),
    (previous?.photos ?? []).map((p) => ({ name: p.file, fingerprint: p.fp })),
    printsOf(read.uploads),
  );
  const left: string[] = [...read.kept];
  // A film named like a still goes with it as a Live Photo's video, so only the still is read.
  const takes = new Set(read.uploads.map((u) => u.file));
  const said = `\n${read.kept.join("\n")}`;
  for (const f of files)
    if (kindOf(f) === "video" && !takes.has(f) && !said.includes(`\n${f}:`))
      left.push(
        `${f}: it goes with a still of the same name (or Live Photo) as one picture, so only the still goes; give a film of its own a name of its own to send it`,
      );
  const pictures = read.uploads.filter((u) => u.kind === "image" || u.kind === "video");
  const tickedCount = { ticked: pictures.filter((u) => ticked(u)).length, of: pictures.length };
  const uploads: Upload[] = [];
  for (const u of read.uploads) {
    const why = galleryKeeps(u, ticked(u));
    if (why) left.push(`${u.file}: ${why}`);
    else uploads.push(u);
  }

  const runs = (await readJson<GalleryRun[]>(storage, runsKey(id))) ?? [];
  const hosted = new Set(await storage.list(`galleries/${id}/`));
  const steps = galleryDiff(
    uploads,
    withSpotsUnclean(previous, uploads, runs),
    hosted,
    input.force === true,
  );
  const counts: Partial<Record<Outcome, number>> = {};
  for (const s of steps) counts[s.outcome] = (counts[s.outcome] ?? 0) + 1;
  const missing = steps.some((s) => s.outcome === "missing");
  const shots: Shot[] = steps.map((s) =>
    s.upload
      ? {
          file: s.upload.name,
          taken: wallTime(s.upload.facts.taken as string),
          fp: s.upload.fingerprint,
          w: s.before?.w ?? 0,
          h: s.before?.h ?? 0,
          film: s.before?.film,
          hdr: s.before?.hdr,
          shareHdr: s.before?.shareHdr,
          print: s.before?.print,
          clean: s.before?.clean,
          tags: {
            who: publicPaths(s.upload.facts.who),
            what: publicPaths(s.upload.facts.what),
            scene: publicPaths(s.upload.facts.scene),
            where: s.upload.facts.town,
          },
          code: s.upload.facts.countryCode,
          before: s.before,
        }
      : {
          file: (s.before as Photo).file,
          taken: (s.before as Photo).taken,
          fp: (s.before as Photo).fp,
          w: (s.before as Photo).w,
          h: (s.before as Photo).h,
          film: (s.before as Photo).film,
          hdr: (s.before as Photo).hdr,
          shareHdr: (s.before as Photo).shareHdr,
          print: (s.before as Photo).print,
          clean: (s.before as Photo).clean,
          tags: s.before,
          before: s.before,
        },
  );
  const today = localDay();
  let yaml: GalleryDetails | undefined;
  let details = false;
  let places: Record<string, Town> = {};
  if (shots.length) {
    const own = readYaml(folder) ?? {};
    const fallback = defaultYaml(folder, shots);
    yaml = {
      ...own,
      title: own.title ?? fallback.title,
      date: own.date ?? fallback.date,
    };
    places = await pinsOf(gazetteer, shots, previous?.places);
    // A cover that is in the folder and not ticked is said as that, not as a file that is gone.
    const cover = own.cover?.toLowerCase();
    if (cover !== undefined && !shots.some((s) => s.file.toLowerCase() === cover)) {
      const there = read.uploads.find((u) => u.name.toLowerCase() === cover);
      if (there)
        throw new InputError(
          `Send stops until ${join(folder, GALLERY_YAML)} is fixed. Its cover, ${there.name}, is in the folder but doesn't go to the gallery (${galleryKeeps(there, ticked(there)) ?? "it isn't among the photos sent"}): tick it, or name another cover.`,
        );
    }
    // Checked before anything goes up: a bad gallery.yaml stops the run here.
    const checked = galleryOf(id, yaml, shots, previous, today, retiredOf(runs), places);
    const problems = pageProblems(checked);
    if (problems.length) {
      const titles = titlesOf(checked.page);
      throw new InputError(
        `Send stops until ${join(folder, GALLERY_YAML)} is fixed. ${problems.map((p) => plainProblem(p, titles)).join(" ")}`,
      );
    }
    // A gallery.yaml edit (a title, a cover) or a retagged photo changes gallery.json with no photo sent.
    details = previous !== undefined && !isDeepStrictEqual(checked, previous);
  }
  const changing = steps.some((s) => s.outcome !== "same" && s.outcome !== "missing");
  // "Download all" needs every photo in the folder and zips small enough for one upload, each
  // by its own size: big originals don't take the small Share zip with them. One that came out
  // too big isn't offered again until the photos change.
  const zipFits = Object.fromEntries(
    ZIPS.map((kind) => [kind, !missing && zipEstimate(uploads, kind) <= ZIP_LIMIT_BYTES]),
  ) as Record<Zip, boolean>;
  const wasTooBig = new Set(changing ? [] : (runs[0]?.tooBig ?? []));
  const zip =
    uploads.length > 0 &&
    ZIPS.some((kind) => zipFits[kind] && !wasTooBig.has(kind) && !hosted.has(keys.zip(id, kind)));
  // A photo gone from the folder that went up with its GPS and camera serial, or an HDR one whose
  // Share download lost its gain map, has its downloads made again on the host.
  const unclean = steps.some((s) => s.outcome === "missing" && redo(s.before as Photo));
  return {
    kind: "gallery",
    path,
    id,
    folder,
    host: client.name,
    dev: client.dev,
    ticked: tickedCount,
    steps: steps.map((s) => ({
      outcome: s.outcome,
      name: s.upload?.name ?? (s.before as Photo).file,
      ...(s.outcome === "renamed" ? { was: (s.before as Photo).file } : {}),
    })),
    counts,
    kept: left.toSorted(),
    details,
    zip,
    todo:
      (changing || details || zip || unclean || (!previous && uploads.length > 0)) &&
      yaml !== undefined,
    gallerySteps: steps,
    uploads,
    shots,
    yaml,
    places,
    previous,
    ...(page.tag === undefined ? {} : { previousTag: page.tag }),
    runs,
    hosted: [...hosted],
    zipFits,
    forced: input.force === true,
  };
};

/**
 * Sends a gallery's plan: its photos' files first, then gallery.json, then the zips and the run.
 * Each photo is noted on this machine as it goes up, so a send that stops, or fails at its last
 * photo, is taken up where it stopped by the next one.
 */
export const sendGallery = (
  tool: ExifTool,
  plan: GalleryPlan,
  job: Job = {},
): Promise<GalleryResult> => {
  // The downloads a send makes are kept for the zips, where it will make them.
  const zips =
    plan.todo &&
    !job.client &&
    ZIPS.some((kind) => plan.zipFits[kind]) &&
    !plan.gallerySteps.some((s) => s.outcome === "missing");
  return zips
    ? withScratch("manage-gallery-kept", (keep) => sendGalleryIn(tool, plan, job, keep))
    : sendGalleryIn(tool, plan, job, undefined);
};

/** {@link sendGallery}, keeping each photo's downloads in `keep` for the zips. */
const sendGalleryIn = async (
  tool: ExifTool,
  plan: GalleryPlan,
  job: Job,
  keep: string | undefined,
): Promise<GalleryResult> => {
  const { id, previous, shots, uploads, runs } = plan;
  const done = (
    sent: number,
    zipNote?: GalleryResult["zipNote"],
    lost: readonly string[] = [],
  ): GalleryResult => ({
    path: plan.path,
    counts: plan.counts,
    sent,
    written: plan.todo,
    ...(zipNote ? { zipNote } : {}),
    ...(lost.length ? { lost } : {}),
  });
  if (!plan.todo) return done(0);
  const yaml = plan.yaml as GalleryDetails;
  const storage = stoppable((job.client ?? clientFromEnv(plan.dev)).storage, job.signal);
  const hosted = new Set(plan.hosted);
  const retired = retiredOf(runs);
  const today = localDay();
  const todo = plan.gallerySteps.filter((s) => s.outcome !== "same" && s.outcome !== "missing");
  const up = todo.filter((s) => sends(s.outcome));
  const missing = plan.gallerySteps.some((s) => s.outcome === "missing");

  // New photos get their ids from the gallery, then their files go up before gallery.json does,
  // so the Worker never lists a photo whose files aren't there yet.
  const planned = galleryOf(id, yaml, shots, previous, today, retired, plan.places);
  // What a run that stopped before the page was written had sent: a photo of the same id and
  // pixels, sent the same way, whose files are all on the host, isn't sent again.
  const journal = sentFile(plan.host, id);
  if (plan.forced) rmSync(journal, { force: true });
  const before = readSent(journal);
  mkdirSync(dirname(journal), { recursive: true });
  const sized = new Map<string, Sent>();
  const step = stepper(job, up.length);
  await pool(up, POOL, async (s) => {
    const u = s.upload as Upload;
    checkStop(job);
    const photo = planned.photos.find((p) => p.file === u.name) as Photo;
    const had = before.get(`${photo.id}\n${u.fingerprint}`);
    const still =
      had !== undefined &&
      (had.hdr === true) === (u.kind === "image" && u.hdr === true) &&
      isDeepStrictEqual(had.print, printOf(u)) &&
      entryFiles(id, { ...photo, ...had } as Photo).every((k) => hosted.has(k));
    const sent = still
      ? had
      : await sendPhoto(tool, storage, id, photo.id, u, { signal: job.signal, keep });
    if (!still)
      appendFileSync(journal, `${JSON.stringify({ photo: photo.id, fp: u.fingerprint, sent })}\n`);
    sized.set(u.name, sent);
    step(u.name);
  });
  // A photo gone from the folder has its hosted files cleaned in place, from its original there.
  const unclean = plan.gallerySteps
    .filter((s) => s.outcome === "missing" && redo(s.before as Photo))
    .map((s) => s.before as Photo);
  const cleaned = new Map<string, Hosted>();
  await pool(unclean, POOL, async (p) => {
    checkStop(job);
    cleaned.set(
      p.id,
      await withScratch("manage-gallery", (dir) => cleanHosted(tool, storage, id, p, dir)),
    );
  });
  /** What a cleaned photo's entry says now: only the downloads and print file the host still has. */
  const afterClean = (p: Photo | undefined): Partial<Sent> => {
    const now = p && cleaned.get(p.id);
    if (!p || !now) return {};
    return {
      clean: true,
      shareHdr: now.downloads && p.hdr ? true : undefined,
      print: now.print ? p.print : undefined,
    };
  };
  const lost = unclean.filter((p) => cleaned.get(p.id)?.downloads === false).map((p) => p.file);
  const gallery = galleryOf(
    id,
    yaml,
    shots.map((s) => Object.assign({}, s, sized.get(s.file), afterClean(s.before))),
    previous,
    today,
    retired,
    plan.places,
  );
  // An old zip goes once the page is written: until the new one is up, "Download all" goes
  // photo by photo. A repair that also renames changes the zips' file names, so they go too.
  // So does one that makes a zip's download anew: a photo sent before it had downloads, or whose
  // HDR came or went, or whose Share download now keeps its gain map, or one sent before its files
  // were cleaned; that zip holds the old file.
  const changed = ZIPS.filter(
    (kind) =>
      unclean.length > 0 ||
      todo.some(
        (s) =>
          s.outcome !== "repaired" ||
          s.before?.file !== s.upload?.name ||
          zipStale(id, s.before as Photo, s.upload as Upload, hosted, kind),
      ),
  );
  // Written over the version the preview read only: another write since (a second tab, an edit
  // in the cloud) is never lost under this one.
  const read: Tagged<unknown> =
    plan.previousTag === undefined
      ? { value: previous }
      : { value: previous, tag: plan.previousTag };
  if (!(await writeJsonIf(storage, keys.gallery(id), gallery, read)))
    throw new InputError(
      `${plan.path} changed since the preview, so its page wasn't written: look again and Sync`,
    );
  // The page names every photo sent: nothing is left to take up again.
  rmSync(journal, { force: true });
  // Only now, with the page written: a send that was refused leaves the zips the page had.
  await pool(changed, POOL, (kind) => storage.delete(keys.zip(id, kind)));
  // A ticked photo is known by its pixels from here on, so a rename doesn't untick it. A
  // preview's gallery is another one: its photos say nothing of this list.
  if (!job.client)
    notePrints(
      plan.path,
      uploads.map((u) => ({ file: u.file, name: u.name, fingerprint: u.fingerprint })),
      seedOf(previous),
    );
  // A re-edit can leave files the new entry doesn't have, such as a film's 4K copy.
  const obsolete = up.flatMap((s) => {
    if (!s.before) return [];
    const now = new Set(entryFiles(id, gallery.photos.find((p) => p.id === s.before?.id) as Photo));
    return entryFiles(id, s.before).filter((k) => !now.has(k));
  });
  await pool(obsolete, POOL, (k) => storage.delete(k));
  let zipNote: GalleryResult["zipNote"];
  // A preview's gallery makes no zips: its "Download all" goes photo by photo.
  // One that came out too big isn't made again while the photos are as they were.
  const wasTooBig = new Set(up.length > 0 || unclean.length > 0 ? [] : (runs[0]?.tooBig ?? []));
  const due = job.client
    ? []
    : ZIPS.filter(
        (kind) =>
          changed.includes(kind) || (!hosted.has(keys.zip(id, kind)) && !wasTooBig.has(kind)),
      );
  const tooBig: Zip[] = [...wasTooBig];
  // Each zip takes the downloads this send made, or the host's, as they are.
  const from: ZipSource = {
    storage,
    gallery: id,
    ids: new Map(gallery.photos.map((p) => [p.file, p.id])),
    kept: keep,
    job,
  };
  if (due.length > 0 && missing) zipNote = "missing";
  else
    for (const kind of due)
      if (
        !plan.zipFits[kind] ||
        // oxlint-disable-next-line no-await-in-loop -- one zip at a time, for the scratch disk
        !(await withScratch("manage-gallery-zip", async (dir) =>
          sendZip(storage, id, await zipFiles(tool, uploads, dir, kind, from), kind, job.signal),
        ))
      ) {
        zipNote = "too big";
        tooBig.push(kind);
      }
  const run: GalleryRun = {
    at: `${new Date().toISOString().slice(0, 19)}Z`,
    command: byOf(job, "sync"),
    counts: plan.counts,
    files: Object.fromEntries(
      plan.gallerySteps.map((s) => [s.upload?.name ?? (s.before as Photo).file, s.outcome]),
    ),
    ...(tooBig.length ? { tooBig } : {}),
    noSpot: true,
  };
  await updateJson<GalleryRun[]>(storage, runsKey(id), (now) => [run, ...(now ?? [])]);
  return done(up.length, zipNote, lost);
};

/** Photos taken out of a gallery, or with `dryRun` to be. */
export interface PhotosRemoved {
  readonly path: string;
  readonly removed: readonly string[];
  readonly written: boolean;
}

/**
 * A gallery without some of its photos: its cover, parts, deliveries and town pins are those of
 * the photos left, and its page names none that went (a cover, a section's pick, a block by one),
 * so the client's page still passes its checks. A page that already fails them is kept as it is:
 * the portal shows the gallery without it either way.
 */
const galleryWithout = (gallery: Gallery, out: ReadonlySet<string>): Gallery => {
  const photos = gallery.photos.filter((p) => !out.has(p.id));
  const parts = new Set(photos.map((p) => p.part));
  const deliveries = new Set(photos.map((p) => p.delivery));
  const towns = new Set(photos.flatMap((p) => (p.where ? [p.where] : [])));
  const read = gallery.page === undefined ? undefined : readGalleryPage(gallery);
  const { places, page: _page, ...rest } = gallery;
  const pins = Object.entries(places ?? {}).filter(([town]) => towns.has(town));
  const first = photos[0];
  // Another removal may have taken the rest since this one was checked.
  if (!first)
    throw new InputError(
      `that would leave ${gallery.id} with no photo: remove the whole gallery instead`,
    );
  return {
    ...rest,
    cover: out.has(gallery.cover) ? first.id : gallery.cover,
    parts: gallery.parts.filter((p) => parts.has(p.id)),
    deliveries: gallery.deliveries.filter((d) => deliveries.has(d.id)),
    photos,
    ...(gallery.page === undefined
      ? {}
      : { page: read?.page ? pageForPhotos(read.page, photos, photos) : gallery.page }),
    ...(pins.length ? { places: Object.fromEntries(pins) } : {}),
  };
};

/**
 * How removal words name files: by file name (or an item's number), or by the cloud's own entry
 * (a gallery photo's id, an item file's number), which two files of one name can't share.
 */
export type RemoveBy = "name" | "entry";

/**
 * Takes named photos out of a gallery: their ids are kept in runs.json first, so no later photo
 * takes one, then the zips, which held them, go, then they leave gallery.json, then their files
 * go at once (a client's photos never wait for a clean-up). A file that fails to go is a stray
 * from then on, which a host check deletes.
 *
 * The gallery is read again just before anything changes and once more as it is written: a
 * removal that would leave it with no photo, as another one took the rest meanwhile, is refused
 * with gallery.json as it was, and its note in runs.json taken back. The zips go before the page
 * is written, never after: a zip that couldn't be deleted must not outlive the photos' removal.
 *
 * @throws InputError for a photo the gallery lacks, or every photo (remove the gallery instead).
 */
export const removePhotos = async (
  path: string,
  names: readonly string[],
  job: Job = {},
  by: RemoveBy = "name",
): Promise<PhotosRemoved> => {
  const client = job.client ?? clientFromEnv(job.dev === true);
  const id = path.slice(path.lastIndexOf("/") + 1);
  if (!GALLERY_ID.test(id))
    throw new InputError(`${id}: a gallery's name is lowercase letters, digits and dashes`);
  const storage = stoppable(client.storage, job.signal);
  const gallery = await readJson<Gallery>(storage, keys.gallery(id));
  if (!gallery) throw new InputError(`${path} has no gallery in ${client.name}`);
  if (!names.length)
    throw new InputError("name the photos to remove, by file name: nothing goes unnamed");
  const gone = [
    ...new Set(
      names.map((w) => {
        const p =
          by === "entry"
            ? gallery.photos.find((x) => x.id === w)
            : gallery.photos.find((x) => x.file.toLowerCase() === w.toLowerCase());
        if (!p) throw new InputError(`${path} has no photo ${w}`);
        return p;
      }),
    ),
  ];
  if (gone.length === gallery.photos.length)
    throw new InputError(`that is every photo in ${path}: remove the whole gallery instead`);
  const result = (written: boolean): PhotosRemoved => ({
    path,
    removed: gone.map((p) => (by === "entry" ? p.id : p.file)),
    written,
  });
  if (job.dryRun === true) return result(false);
  confirmed(
    job,
    gone.map((p) => (by === "entry" ? p.id : p.file)),
    true,
  );
  job.begin?.();
  checkStop(job);
  const out = new Set(gone.map((p) => p.id));
  // Read again: with the rest gone since the look above, nothing is touched.
  const fresh = await readJson<Gallery>(storage, keys.gallery(id));
  galleryWithout(fresh ?? gallery, out);
  const run: GalleryRun = {
    at: `${new Date().toISOString().slice(0, 19)}Z`,
    command: byOf(job, "remove"),
    counts: { removed: gone.length },
    files: Object.fromEntries(gone.map((p) => [p.file, "removed" as const])),
    retired: [...out],
  };
  // Kept before gallery.json changes, so the ids are never free for a new photo.
  await updateJson<GalleryRun[]>(storage, runsKey(id), (now) => [run, ...(now ?? [])]);
  await pool(ZIPS, POOL, (kind) => storage.delete(keys.zip(id, kind)));
  try {
    await updateJson<Gallery>(storage, keys.gallery(id), (now) =>
      galleryWithout(now ?? gallery, out),
    );
  } catch (error) {
    // Refused as it was written: the photos are still in the gallery, so the note goes.
    if (error instanceof InputError)
      await updateJson<GalleryRun[]>(storage, runsKey(id), (now) =>
        (now ?? []).filter(
          (r) =>
            !(
              r.at === run.at &&
              r.command === run.command &&
              isDeepStrictEqual(r.retired, run.retired)
            ),
        ),
      );
    throw error;
  }
  try {
    await pool(
      gone.flatMap((p) => entryFiles(id, p)),
      POOL,
      (k) => storage.delete(k),
    );
  } catch (error) {
    throw new Error(
      `${(error as Error).message}; the photos are out of the gallery, and a host check of ${path} deletes the files left`,
      { cause: error },
    );
  }
  return result(true);
};
