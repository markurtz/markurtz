// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Syncs a folder of photos and films with its Studio album (media plan N-023 to N-029):
 * `mise run web:setup --media <folder>`, or `node .config/mise/tasks/web/lib/media.ts <folder>`.
 *
 * The album is the folder's name when that is a Studio album's slug, else `--album <slug>`. Each
 * file is matched by name to the album's entries in content/media.yaml, which record the file
 * each came from (`source: { name, sha256 }`):
 *
 * - Same hash: skipped. A size missing from the bucket is uploaded again, so a run that stopped
 *   halfway heals on the next one.
 * - New hash: replaced under a new version. The old version's files stay on the media host, listed
 *   in content/media-retired.yaml, since the live site may be built from a release that still
 *   names them.
 * - New name: added, into the album's first placeholder, else under the next number nobody has
 *   used, and appended to the album's `photos` list.
 * - Gone from the folder: listed and left alone; `--prune` removes its entry, lists its files in
 *   content/media-retired.yaml, and adds its number to the album's `retired` list, so the number is
 *   never given out again.
 *
 * `--clean` deletes the files listed in content/media-retired.yaml at least 30 days ago, which no
 * entry names any more. A waiting period is the only way: an R2 lifecycle rule counts days from a
 * file's upload, not from when it was replaced.
 *
 * Each photo is a folder on the media host, `studio/<album>/<nn>/<width>-<version>.webp`, and a
 * film `studio/<album>/film/video-<version>.mp4` with `poster-<version>.jpg`; the version is the
 * first 8 hex characters of the source's sha256 (src/lib/media-files.ts).
 *
 * Only added and replaced photos are checked for camera, lens, capture time, offset and location
 * (N-025) and repaired where it can into a sidecar `<name>.xmp`, never the original (N-026):
 * `--shift <±HH:MM>` first, then `--track <file.gpx>`, the midpoint of close neighbors
 * (`--near-minutes` 30, `--near-km` 2), a time from sequence order, and the offset from the place.
 * A gap stops the run unless `--allow-missing`. The plan, repairs and gaps are printed, and it asks
 * before changing anything (`--yes` skips the question).
 *
 * Tags come from Lightroom's keywords (photo tags plan N-021, N-026): a keyword under a top-level
 * Subject, People or Theme keyword is a tag in that group, checked against content/labels.yaml; a
 * keyword with no group or not in the list stops the run, named. `--tags-only` rereads the keywords
 * of photos already uploaded into media.yaml and uploads nothing.
 *
 * Sizes are WebP at 480, 960, 1600 and 2400 px (never wider than the original), keeping the
 * metadata and the sidecar's repairs; `--strip-gps` leaves the location out. A film's poster is a
 * still beside it (`<name>.jpg`) or its first frame through ffmpeg. New entries get alt text
 * (asked, or from `--alt-file`), the credit Mark Kurtz and the licence CC BY-NC 4.0.
 *
 * Each photo also gets a blurred preview in media.yaml (media N-035): a 16-pixel-wide WebP data URI
 * of under 600 bytes. A re-run adds one to every photo in the folder that lacks it, uploading
 * nothing (N-037), and `--previews` adds one to every photo in media.yaml that lacks it, from
 * src/assets/photos or the media host's smallest size, with no folder at all.
 *
 * The bucket's settings come from Mark's own .env, never from CI: MEDIA_DRIVER=r2, R2_ACCOUNT_ID,
 * R2_BUCKET (markurtz-media), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and PUBLIC_MEDIA_BASE, from
 * the bucket-scoped token DEVELOPING.md describes. R2_CLIENT_BUCKET is for 0.2's private galleries
 * and isn't read here.
 *
 * @module
 */

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import sharp from "sharp";
import {
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  type Document,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";
import {
  PREVIEW_MAX_BYTES,
  filmFile,
  imageFile,
  posterFile,
} from "../../../../../src/lib/media-files.ts";
import { siteConfig } from "../../../../../src/site.config.ts";
import { storageFromEnv, type Storage } from "./storage.ts";

/** The widths the site serves, in px (src/lib/html.ts reads them from media.yaml). */
export const WIDTHS = [480, 960, 1600, 2400] as const;
/** The licence a new photo or film gets unless `--licence` says otherwise. */
export const DEFAULT_LICENCE = "CC BY-NC 4.0";
/** The credit a new photo or film gets unless `--credit` says otherwise. */
export const DEFAULT_CREDIT = "Mark Kurtz";
/** The neighbor limits for a location between two photos. */
export const NEAR = { minutes: 30, km: 2 } as const;
/** The media list, relative to the repo. */
export const MEDIA_YAML = "content/media.yaml";
/** The Studio albums, relative to the repo. */
export const STUDIO_DIR = "content/studio";
/** Files a replace or prune took out of media.yaml, with the day each was taken out. */
export const RETIRED_YAML = "content/media-retired.yaml";
/** How long a retired file stays on the media host: longer than a release stays live unreplaced. */
export const RETIRE_DAYS = 30;
/** How many hex characters of the source's sha256 make its version (N-029). */
const VERSION_LENGTH = 8;
/** WebP quality for every size. */
const WEBP_QUALITY = 82;
/** Poster JPEG quality. */
const POSTER_QUALITY = 82;
const PHOTO_EXT = new Set([".jpg", ".jpeg", ".heic", ".heif", ".tif", ".tiff", ".png", ".webp"]);
const FILM_EXT = new Set([".mp4"]);
const STILL_EXT = [".jpg", ".jpeg", ".png", ".webp"];
const EARTH_KM = 6371;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
/** A film's rotation, in degrees, that turns it on its side. */
const SIDEWAYS = new Set([90, 270]);

/** The five things every photo needs (N-025). */
export const FIELDS = ["camera", "lens", "time", "offset", "location"] as const;
export type Field = (typeof FIELDS)[number];

/** One photo as the helper sees it: what the file and its sidecar say. */
export interface Photo {
  readonly file: string;
  /** The number in its name (IMG_0042 → 42), for sequence order. */
  readonly seq: number | undefined;
  camera?: string | undefined;
  lens?: string | undefined;
  /** Local capture time, "YYYY:MM:DD HH:MM:SS". */
  time?: string | undefined;
  /** Offset from UTC, "+HH:MM". */
  offset?: string | undefined;
  lat?: number | undefined;
  lon?: number | undefined;
  width: number;
  height: number;
}

/** One repair, listed for approval and written to the sidecar. */
export interface Repair {
  readonly file: string;
  readonly field: Field;
  readonly value: string;
  readonly rule: string;
}

/** Repair options (see the module comment). */
export interface RepairOptions {
  readonly shift?: string | undefined;
  readonly nearMinutes?: number | undefined;
  readonly nearKm?: number | undefined;
  /** The IANA time zone at a location (the real one asks exiftool's geolocation database). */
  readonly zoneAt: (lat: number, lon: number) => string | undefined;
  /** Positions from a GPS track, by file (the real one runs exiftool -geotag). */
  readonly track?: ((photos: readonly Photo[]) => Map<string, [number, number]>) | undefined;
}

// --- time and place -------------------------------------------------------------------------

const TIME = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/;
const OFFSET = /^([+-])(\d{2}):?(\d{2})$/;

/** A capture time as milliseconds, read as if it were UTC (wall-clock arithmetic). */
export const wallMs = (time: string): number => {
  const m = TIME.exec(time);
  if (!m) throw new Error(`not an EXIF time: ${time}`);
  const [, y, mo, d, h, mi, s] = m.map(Number) as number[];
  return Date.UTC(y as number, (mo as number) - 1, d, h, mi, s);
};

/** Milliseconds back to an EXIF time. */
export const wallTime = (ms: number): string =>
  new Date(ms).toISOString().slice(0, 19).replace(/-/g, ":").replace("T", " ");

/** An offset in minutes: "+05:30" → 330. */
export const offsetMinutes = (offset: string): number => {
  const m = OFFSET.exec(offset.trim());
  if (!m) throw new Error(`not an offset (±HH:MM): ${offset}`);
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
};

/** Minutes as an offset: 330 → "+05:30". */
export const formatOffset = (minutes: number): string => {
  const a = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
};

/** The offset a time zone had at a local wall time (DST included). */
export const zoneOffset = (zone: string, time: string): string => {
  const wall = wallMs(time);
  const at = (utc: number): number => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .formatToParts(new Date(utc))
        .map((x) => [x.type, x.value]),
    );
    const local = Date.UTC(
      Number(parts["year"]),
      Number(parts["month"]) - 1,
      Number(parts["day"]),
      Number(parts["hour"]),
      Number(parts["minute"]),
      Number(parts["second"]),
    );
    return Math.round((local - utc) / MS_PER_MINUTE);
  };
  // Guess with the offset at the wall time read as UTC, then once more at the corrected moment.
  const first = at(wall);
  return formatOffset(at(wall - first * MS_PER_MINUTE));
};

/** Degrees to radians. */
const rad = (d: number): number => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export const distanceKm = (a: [number, number], b: [number, number]): number => {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
};

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/**
 * The point halfway between two close places. The longitude goes the short way round, so two
 * places either side of the antimeridian meet near it, not at 0.
 */
export const midpoint = (a: [number, number], b: [number, number]): [number, number] => {
  const d = ((b[1] - a[1] + 540) % 360) - 180;
  const lon = ((a[1] + d / 2 + 540) % 360) - 180;
  return [round6((a[0] + b[0]) / 2), round6(lon)];
};

/** The number in a file's name, for sequence order: DSC04217.jpg → 4217. */
export const sequenceOf = (file: string): number | undefined => {
  const m = /(\d+)(?!.*\d)/.exec(basename(file, extname(file)));
  return m ? Number(m[1]) : undefined;
};

// --- the checks and repairs -----------------------------------------------------------------

/** What a photo is missing of the five fields. */
export const gaps = (p: Photo, opts: { stripGps?: boolean | undefined } = {}): Field[] =>
  FIELDS.filter((f) => {
    if (f === "camera") return !p.camera;
    if (f === "lens") return !p.lens;
    if (f === "time") return !p.time;
    if (f === "offset") return !p.offset;
    return !opts.stripGps && (p.lat === undefined || p.lon === undefined);
  });

/**
 * Repairs a batch in place, in the order the module comment gives, and returns every repair.
 * Photos are worked through in capture order, then sequence order.
 */
export const repair = (photos: Photo[], opts: RepairOptions): Repair[] => {
  const out: Repair[] = [];
  const note = (p: Photo, field: Field, value: string, rule: string): void => {
    out.push({ file: p.file, field, value, rule });
  };
  const minutes = opts.nearMinutes ?? NEAR.minutes;
  const km = opts.nearKm ?? NEAR.km;

  if (opts.shift) {
    const by = offsetMinutes(opts.shift);
    for (const p of photos)
      if (p.time) {
        p.time = wallTime(wallMs(p.time) + by * MS_PER_MINUTE);
        note(p, "time", p.time, `--shift ${opts.shift}`);
      }
  }

  if (opts.track) {
    const found = opts.track(photos.filter((p) => p.lat === undefined && p.time));
    for (const p of photos) {
      const at = found.get(p.file);
      if (p.lat !== undefined || !at) continue;
      [p.lat, p.lon] = [round6(at[0]), round6(at[1])];
      note(p, "location", `${p.lat}, ${p.lon}`, "GPS track");
    }
  }

  // A location between two neighbors in time, when they are close in time and place.
  const timed = photos
    .filter((p) => p.time)
    .toSorted((a, b) => wallMs(a.time as string) - wallMs(b.time as string));
  for (const [i, p] of timed.entries()) {
    if (p.lat !== undefined) continue;
    const before = timed.slice(0, i).findLast((q) => q.lat !== undefined);
    const after = timed.slice(i + 1).find((q) => q.lat !== undefined);
    if (!before || !after) continue;
    const span = (wallMs(after.time as string) - wallMs(before.time as string)) / MS_PER_MINUTE;
    const a: [number, number] = [before.lat as number, before.lon as number];
    const b: [number, number] = [after.lat as number, after.lon as number];
    if (span > minutes || distanceKm(a, b) > km) continue;
    [p.lat, p.lon] = midpoint(a, b);
    note(
      p,
      "location",
      `${p.lat}, ${p.lon}`,
      `midpoint of ${basename(before.file)} and ${basename(after.file)}`,
    );
  }

  // A capture time from its place in a numbered sequence.
  const numbered = photos
    .filter((p) => p.seq !== undefined)
    .toSorted((a, b) => (a.seq as number) - (b.seq as number));
  for (const [i, p] of numbered.entries()) {
    if (p.time) continue;
    const before = numbered.slice(0, i).findLast((q) => q.time);
    const after = numbered.slice(i + 1).find((q) => q.time);
    // Two cameras can number files alike: neighbors with the same number say nothing of the time.
    if (!before || !after || before.seq === after.seq) continue;
    const t0 = wallMs(before.time as string);
    const t1 = wallMs(after.time as string);
    const share =
      ((p.seq as number) - (before.seq as number)) /
      ((after.seq as number) - (before.seq as number));
    p.time = wallTime(Math.round((t0 + (t1 - t0) * share) / 1000) * 1000);
    note(p, "time", p.time, `between ${basename(before.file)} and ${basename(after.file)}`);
  }

  // The offset its place had on that date.
  for (const p of photos) {
    if (p.offset || !p.time || p.lat === undefined || p.lon === undefined) continue;
    const zone = opts.zoneAt(p.lat, p.lon);
    if (!zone) continue;
    p.offset = zoneOffset(zone, p.time);
    note(p, "offset", p.offset, `time zone ${zone}`);
  }
  return out;
};

// --- exiftool ---------------------------------------------------------------------------------

/** Runs exiftool (pinned in mise) and returns its output. */
export const exiftool = (args: readonly string[]): string =>
  execFileSync("exiftool", [...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

type Tags = Record<string, string | number | undefined>;

const READ = [
  "-Make",
  "-Model",
  "-LensModel",
  "-LensID",
  "-DateTimeOriginal",
  "-OffsetTimeOriginal",
  "-GPSLatitude",
  "-GPSLongitude",
  "-ImageWidth",
  "-ImageHeight",
  "-Rotation",
];

/** Reads a set of files' tags as numbers where they are numbers. */
const readTags = (files: readonly string[]): Tags[] =>
  files.length ? (JSON.parse(exiftool(["-j", "-n", ...READ, ...files])) as Tags[]) : [];

/** The sidecar beside a file: IMG_1.jpg → IMG_1.xmp. */
export const sidecarOf = (file: string): string => file.slice(0, -extname(file).length) + ".xmp";

/** Reads a folder's photos, with any earlier repairs from their sidecars on top. */
export const readPhotos = (files: readonly string[]): Photo[] => {
  const side = new Map(
    readTags(files.map(sidecarOf).filter((f) => existsSync(f))).map((t) => [
      String(t["SourceFile"]),
      t,
    ]),
  );
  return readTags(files).map((t): Photo => {
    const file = String(t["SourceFile"]);
    const s = side.get(sidecarOf(file)) ?? {};
    const pick = (k: string): string | number | undefined => s[k] ?? t[k];
    const time = pick("DateTimeOriginal");
    const timeText = time === undefined ? undefined : String(time);
    // An XMP time carries its own offset: "2026:01:10 14:05:00-03:00".
    const inline = timeText ? /([+-]\d{2}:\d{2})$/.exec(timeText)?.[1] : undefined;
    const make = pick("Make");
    const model = pick("Model");
    const lens = pick("LensModel") ?? pick("LensID");
    const lat = pick("GPSLatitude");
    const lon = pick("GPSLongitude");
    return {
      file,
      seq: sequenceOf(file),
      camera: [make, model].filter(Boolean).join(" ") || undefined,
      lens: lens === undefined || lens === "" ? undefined : String(lens),
      time: timeText ? timeText.slice(0, 19) : undefined,
      offset: (pick("OffsetTimeOriginal") as string | undefined) ?? inline,
      lat: typeof lat === "number" ? lat : undefined,
      lon: typeof lon === "number" ? lon : undefined,
      width: Number(t["ImageWidth"]),
      height: Number(t["ImageHeight"]),
    };
  });
};

/** The time zone at a place, from exiftool's own geolocation database (cities over 2,000). */
export const zoneAt =
  (probe: string) =>
  (lat: number, lon: number): string | undefined =>
    exiftool(["-s3", "-api", `geolocation=${lat},${lon}`, "-GeolocationTimeZone", probe]).trim() ||
    undefined;

/** Positions from a GPX track, by capture time, without writing to any original. */
export const trackPositions =
  (gpx: string) =>
  (photos: readonly Photo[]): Map<string, [number, number]> => {
    const found = new Map<string, [number, number]>();
    const dir = mkdtempSync(join(tmpdir(), "geotag-"));
    try {
      for (const p of photos) {
        if (!p.time) continue;
        const out = join(dir, `${basename(p.file)}.xmp`);
        const geotime = `${p.time}${p.offset ?? "+00:00"}`;
        const r = spawnSync(
          "exiftool",
          ["-q", "-q", "-geotag", gpx, `-geotime=${geotime}`, "-o", out, p.file],
          {
            encoding: "utf8",
          },
        );
        if (r.status !== 0 || !existsSync(out)) continue;
        const [t] = readTags([out]);
        if (typeof t?.["GPSLatitude"] === "number" && typeof t["GPSLongitude"] === "number")
          found.set(p.file, [t["GPSLatitude"], t["GPSLongitude"]]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return found;
  };

/** An empty XMP packet, for a new sidecar. */
const EMPTY_XMP = `<?xpacket begin='' id='W5M0MpCehiHzreSzNTczkc9d'?>
<x:xmpmeta xmlns:x='adobe:ns:meta/'><rdf:RDF xmlns:rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#'></rdf:RDF></x:xmpmeta>
<?xpacket end='w'?>
`;

/** The exiftool assignments that write a photo's repaired fields to a group (XMP or EXIF). */
const assignments = (p: Photo, fields: ReadonlySet<Field>, group: "XMP" | "EXIF"): string[] => {
  const args: string[] = [];
  if ((fields.has("time") || fields.has("offset")) && p.time) {
    if (group === "XMP") args.push(`-XMP-exif:DateTimeOriginal=${p.time}${p.offset ?? ""}`);
    else {
      args.push(`-EXIF:DateTimeOriginal=${p.time}`);
      if (p.offset) args.push(`-EXIF:OffsetTimeOriginal=${p.offset}`);
    }
  }
  if (fields.has("location") && p.lat !== undefined && p.lon !== undefined) {
    const g = group === "XMP" ? "XMP-exif" : "EXIF";
    args.push(`-${g}:GPSLatitude=${p.lat}`, `-${g}:GPSLongitude=${p.lon}`);
    if (group === "EXIF")
      args.push(
        `-EXIF:GPSLatitudeRef=${p.lat < 0 ? "S" : "N"}`,
        `-EXIF:GPSLongitudeRef=${p.lon < 0 ? "W" : "E"}`,
      );
  }
  return args;
};

/** Writes a photo's repairs to its sidecar, never to the original (N-026). */
export const writeSidecar = (p: Photo, fields: ReadonlySet<Field>): void => {
  const args = assignments(p, fields, "XMP");
  if (!args.length) return;
  const side = sidecarOf(p.file);
  if (!existsSync(side)) writeFileSync(side, EMPTY_XMP);
  exiftool(["-q", "-overwrite_original", ...args, side]);
};

// --- sizes and films --------------------------------------------------------------

/** How wide a photo's blurred preview is, in pixels (media N-035). */
export const PREVIEW_WIDTH = 16;

/** The WebP qualities a preview tries, best first, until one fits. */
const PREVIEW_QUALITIES = [50, 30, 10] as const;

/**
 * A photo's blurred preview (media N-035): a 16-pixel-wide WebP with no metadata, as a data URI
 * that media.yaml stores and every page inlines behind the photo while it loads.
 *
 * @param input The photo's file, or its bytes.
 */
export const makePreview = async (input: string | Uint8Array): Promise<string> => {
  /* oxlint-disable no-await-in-loop -- the next quality is tried only when this one is too big */
  for (const quality of PREVIEW_QUALITIES) {
    const webp = await sharp(input)
      .rotate()
      .resize({ width: PREVIEW_WIDTH })
      .webp({ quality })
      .toBuffer();
    if (webp.length <= PREVIEW_MAX_BYTES)
      return `data:image/webp;base64,${webp.toString("base64")}`;
  }
  /* oxlint-enable no-await-in-loop */
  throw new Error(`A preview of this photo takes more than ${PREVIEW_MAX_BYTES} bytes`);
};

/** The widths a photo gets: the site's, never wider than the original. */
export const widthsFor = (width: number): number[] => {
  const fit = WIDTHS.filter((w) => w <= width);
  return fit.length ? fit : [width];
};

/**
 * One size of a photo as WebP, with the original's EXIF and XMP (sharp drops them unless asked),
 * the repairs written into its EXIF, and no location when `stripGps` is set.
 */
export const makeSize = async (
  p: Photo,
  width: number,
  out: string,
  repaired: ReadonlySet<Field>,
  stripGps = false,
): Promise<void> => {
  await sharp(p.file)
    .rotate()
    .resize({ width })
    .keepMetadata()
    .webp({ quality: WEBP_QUALITY })
    .toFile(out);
  const args = assignments(
    p,
    stripGps ? new Set([...repaired].filter((f) => f !== "location")) : repaired,
    "EXIF",
  );
  if (stripGps) args.push("-gps:all=", "-XMP-exif:GPS*=");
  // -m: sharp's WebP EXIF header is one exiftool calls "improper", harmlessly.
  if (args.length) exiftool(["-q", "-m", "-overwrite_original", ...args, out]);
};

/** Whether a file is a film's still: the film's name with a still's extension, in any case. */
const isStillOf = (film: string, file: string): boolean => {
  const stem = basename(film, extname(film));
  return STILL_EXT.some((e) => basename(file).toLowerCase() === `${stem}${e}`.toLowerCase());
};

/** A film's poster: the still beside it (`.jpg` or `.JPG` alike), or its first frame through ffmpeg. */
export const makePoster = async (film: string, width: number, out: string): Promise<void> => {
  const stem = basename(film, extname(film));
  const still = readdirSync(dirname(film))
    .toSorted()
    .map((f) => join(dirname(film), f))
    .find((f) => isStillOf(film, f));
  const tmp = still ? undefined : mkdtempSync(join(tmpdir(), "poster-"));
  try {
    let source = still;
    if (tmp) {
      const frame = join(tmp, "frame.png");
      const r = spawnSync("ffmpeg", ["-v", "error", "-i", film, "-frames:v", "1", frame]);
      if (r.status !== 0 || !existsSync(frame))
        throw new Error(
          `${basename(film)} needs a poster: put a still named ${stem}.jpg beside it, or install ffmpeg`,
        );
      source = frame;
    }
    await sharp(source)
      .rotate()
      .resize({ width })
      .jpeg({ quality: POSTER_QUALITY, mozjpeg: true })
      .toFile(out);
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
};

// --- tags ------------------------------------------------------------------------------------

/** The tag groups (photo tags plan N-020), as Lightroom's top-level keywords name them. */
export const TAG_GROUPS = ["subject", "people", "theme"] as const;
export type TagGroup = (typeof TAG_GROUPS)[number];
/** A photo's tags, by group; a group with none is left out. */
export type PhotoTags = Partial<Record<TagGroup, string[]>>;
/** The checked lists, from content/labels.yaml's `media`. */
export type TagLists = Readonly<Record<TagGroup, readonly string[]>>;
/** The labels file, relative to the repo. */
export const LABELS_YAML = "content/labels.yaml";

/** Reads the tag lists from the labels file. */
export const readTagLists = (file: string = LABELS_YAML): TagLists => {
  const media = (parseDocument(readFileSync(file, "utf8")).toJS() as { media?: Partial<TagLists> })
    .media;
  return Object.fromEntries(TAG_GROUPS.map((g) => [g, media?.[g] ?? []])) as TagLists;
};

/**
 * Each file's Lightroom keywords, as exported in lr:hierarchicalSubject (`Subject|Penguin`), from
 * the file and its sidecar. Lightroom leaves synonyms and keywords marked "don't export" out of
 * that field, so they are never read.
 */
export const readKeywords = (files: readonly string[]): Map<string, string[]> => {
  const all = [...files, ...files.map(sidecarOf).filter((f) => existsSync(f))];
  if (!all.length) return new Map();
  const rows = JSON.parse(exiftool(["-j", "-XMP-lr:HierarchicalSubject", ...all])) as Tags[];
  const found = new Map<string, string[]>(files.map((f) => [f, []]));
  for (const row of rows) {
    const source = String(row["SourceFile"]);
    const file = files.find((f) => f === source || sidecarOf(f) === source);
    const value = row["HierarchicalSubject"] as unknown;
    const list = Array.isArray(value)
      ? value.map(String)
      : value === undefined
        ? []
        : [String(value)];
    if (file) found.set(file, [...new Set([...(found.get(file) ?? []), ...list])]);
  }
  return found;
};

/**
 * Files keywords into tag groups (photo tags plan N-026): the top-level keyword (Subject, People or
 * Theme) names the group, and the keyword itself is the tag, in lower case except people's names.
 * A keyword with no group, under another parent, or missing from its list is a problem, named.
 */
export const tagsFrom = (
  keywords: readonly string[],
  lists: TagLists,
): { tags: PhotoTags | undefined; problems: string[] } => {
  const tags: PhotoTags = {};
  const problems: string[] = [];
  for (const keyword of keywords) {
    const parts = keyword
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    const group = parts[0]?.toLowerCase() as TagGroup | undefined;
    const leaf = parts.at(-1) ?? "";
    if (parts.length === 1) {
      // A group's own keyword on its own carries no tag.
      if (!TAG_GROUPS.includes(group as TagGroup))
        problems.push(
          `"${keyword}" has no group: file it under Subject, People or Theme in Lightroom`,
        );
      continue;
    }
    if (!group || !TAG_GROUPS.includes(group)) {
      problems.push(`"${keyword}" is under "${parts[0]}", not Subject, People or Theme`);
      continue;
    }
    const tag = group === "people" ? leaf : leaf.toLowerCase();
    if (!lists[group].includes(tag)) {
      problems.push(`${group} tag "${tag}" is not in ${LABELS_YAML}: add it, or fix the keyword`);
      continue;
    }
    tags[group] = [...new Set([...(tags[group] ?? []), tag])];
  }
  const any = TAG_GROUPS.some((g) => tags[g]?.length);
  return { tags: any ? tags : undefined, problems };
};

// --- the index: media.yaml and the album ------------------------------------------------

/** One entry in media.yaml, as the helper writes it. */
export interface Entry {
  readonly kind: "images" | "films";
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly widths?: readonly number[] | undefined;
  readonly version?: string | undefined;
  readonly source?: { readonly name: string; readonly sha256: string } | undefined;
  readonly placeholder?: boolean | undefined;
  readonly alt?: string | undefined;
  readonly credit?: string | undefined;
  readonly licence?: string | undefined;
  readonly tags?: PhotoTags | undefined;
  /** When it was taken, local time with its offset (test pass N-052). */
  readonly taken?: string | undefined;
  /** The blurred preview, a WebP data URI (media N-035). */
  readonly preview?: string | undefined;
}

/**
 * A photo's capture time as media.yaml stores it (test pass N-052): ISO 8601 local time with its
 * offset, such as `2024-12-28T09:25:01-03:00`, or without the offset when it has none.
 *
 * @returns Nothing for a photo with no capture time.
 */
export const takenOf = (p: Pick<Photo, "time" | "offset"> | undefined): string | undefined => {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/.exec(p?.time ?? "");
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}${p?.offset ?? ""}` : undefined;
};

/** An album's folder on the media host: `studio/<slug>/`. */
export const albumPrefix = (album: string): string => `studio/${album}/`;

/** The file's sha256, in hex. */
export const sha256Of = (file: string): string =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/** Every file an entry has on the media host (N-027). */
export const filesOf = (e: Entry): string[] => {
  if (!e.version) return [];
  if (e.kind === "films") return [filmFile(e.key, e.version), posterFile(e.key, e.version)];
  return (e.widths ?? []).map((w) => imageFile(e.key, e.version as string, w));
};

/** The entries of one kind in media.yaml whose key is inside a prefix. */
const entriesIn = (doc: Document, kind: Entry["kind"], prefix: string): Entry[] => {
  const list = doc.get(kind);
  if (!isSeq(list)) throw new Error(`${MEDIA_YAML} has no ${kind} list`);
  return list.items
    .filter((it) => isMap(it) && String(it.get("key")).startsWith(prefix))
    .map((it) => Object.assign((it as YAMLMap).toJSON() as object, { kind }) as Entry);
};

/**
 * Writes one entry into media.yaml, keeping its comments and the order: replaces the entry
 * with the same key in place (keeping its caption and anything else the helper doesn't set),
 * or appends a new one.
 */
export const putEntry = (doc: Document, e: Entry): void => {
  const list = doc.get(e.kind);
  if (!isSeq(list)) throw new Error(`${MEDIA_YAML} has no ${e.kind} list`);
  const { kind: _kind, ...fields } = e;
  const at = list.items.findIndex((it) => isMap(it) && it.get("key") === e.key);
  const old = at >= 0 ? (list.items[at] as YAMLMap).toJSON() : {};
  const merged: Record<string, unknown> = { ...old, ...fields };
  delete merged["placeholder"];
  if (e.kind === "films") delete merged["widths"];
  // The order a reader expects: key and size, then the file, then the words.
  const order = ["key", "width", "height", "widths", "version", "source", "taken"];
  const node = doc.createNode(
    Object.fromEntries([
      ...order.filter((k) => merged[k] !== undefined).map((k) => [k, merged[k]]),
      ...Object.entries(merged).filter(([k, v]) => !order.includes(k) && v !== undefined),
    ]),
  );
  if (at >= 0) list.items[at] = node;
  else list.items.push(node);
};

/** Removes the entry with a key from media.yaml. */
export const dropEntry = (doc: Document, kind: Entry["kind"], key: string): void => {
  const list = doc.get(kind);
  if (!isSeq(list)) return;
  list.items = list.items.filter((it) => !(isMap(it) && it.get("key") === key));
};

/** The number a photo key ends in (`studio/antarctica/07` → 7). */
const numberOf = (key: string): number => Number(/\/(\d+)$/.exec(key)?.[1] ?? 0);

// --- the plan -----------------------------------------------------------------------------

/** What a run does with each file and entry (N-028). */
export type Step =
  | { readonly do: "skip"; readonly file: string; readonly entry: Entry }
  | { readonly do: "add"; readonly file: string; readonly key: string; readonly film: boolean }
  | { readonly do: "replace"; readonly file: string; readonly entry: Entry }
  | {
      readonly do: "missing";
      readonly file: string;
      readonly entry: Entry;
      readonly absent: readonly string[];
    }
  | { readonly do: "gone"; readonly entry: Entry };

/** A folder's files, split into films and photos, in name order. */
export const folderFiles = (folder: string): { films: string[]; photos: string[] } => {
  const files = readdirSync(folder)
    .filter((f) => !f.startsWith("."))
    .map((f) => join(folder, f))
    .toSorted((a, b) => (sequenceOf(a) ?? 0) - (sequenceOf(b) ?? 0) || a.localeCompare(b));
  const films = files.filter((f) => FILM_EXT.has(extname(f).toLowerCase()));
  const photos = files.filter(
    (f) => PHOTO_EXT.has(extname(f).toLowerCase()) && !films.some((film) => isStillOf(film, f)),
  );
  return { films, photos };
};

/**
 * Works out what to do (N-028): each file is matched to the album's entries by its name. The
 * same hash is skipped (or healed, when a size is missing from the bucket); a new hash is
 * replaced; a new name is added, into the album's first placeholder, else under the next number
 * nobody has used, retired numbers included; an entry whose file is gone from the folder is listed.
 *
 * @param bucket Every file under the album's prefix on the media host.
 */
export const plan = (
  album: string,
  files: { readonly films: readonly string[]; readonly photos: readonly string[] },
  doc: Document,
  albumPhotos: readonly string[],
  bucket: ReadonlySet<string>,
  hashOf: (file: string) => string = sha256Of,
  retired: readonly number[] = [],
): Step[] => {
  const prefix = albumPrefix(album);
  const entries = [...entriesIn(doc, "images", prefix), ...entriesIn(doc, "films", prefix)];
  const byName = new Map(entries.filter((e) => e.source).map((e) => [e.source?.name, e]));
  const steps: Step[] = [];
  // Placeholders in the album's order, then numbers past every one used, here or in the bucket.
  const free = albumPhotos.filter((k) =>
    entries.some((e) => e.kind === "images" && e.key === k && e.placeholder),
  );
  let next =
    Math.max(
      0,
      ...entries.filter((e) => e.kind === "images").map((e) => numberOf(e.key)),
      ...[...bucket].map((f) => numberOf(f.slice(0, f.lastIndexOf("/")))),
      // A number --prune retired is never given out again (N-062).
      ...retired,
    ) + 1;
  const filmKey = `${prefix}film`;
  for (const file of [...files.films, ...files.photos]) {
    const film = files.films.includes(file);
    const known = byName.get(basename(file));
    if (!known) {
      if (film) {
        const real = entries.find((e) => e.key === filmKey && !e.placeholder);
        if (real)
          throw new Error(
            `${album} already has a film, ${real.source?.name ?? filmKey}: an album has one film`,
          );
        steps.push({ do: "add", file, key: filmKey, film });
      } else {
        const key = free.shift() ?? `${prefix}${String(next++).padStart(2, "0")}`;
        steps.push({ do: "add", file, key, film });
      }
      continue;
    }
    if (known.source?.sha256 !== hashOf(file)) {
      steps.push({ do: "replace", file, entry: known });
      continue;
    }
    const absent = filesOf(known).filter((f) => !bucket.has(f));
    steps.push(
      absent.length
        ? { do: "missing", file, entry: known, absent }
        : { do: "skip", file, entry: known },
    );
  }
  const names = new Set([...files.films, ...files.photos].map((f) => basename(f)));
  for (const e of entries)
    if (e.source && !names.has(e.source.name)) steps.push({ do: "gone", entry: e });
  return steps;
};

/** One line per step, for the review before anything changes. */
export const describe = (s: Step, prune = false): string => {
  switch (s.do) {
    case "skip":
      return `skip     ${basename(s.file)}  (${s.entry.key}, unchanged)`;
    case "add":
      return `add      ${basename(s.file)}  → ${s.key}`;
    case "replace":
      return `replace  ${basename(s.file)}  → ${s.entry.key}  (changed since ${s.entry.version})`;
    case "missing":
      return `missing  ${basename(s.file)}  → ${s.entry.key}: upload ${s.absent.map((f) => basename(f)).join(", ")}`;
    case "gone":
      return prune
        ? `prune    ${s.entry.source?.name}  (${s.entry.key}: entry and files removed)`
        : `gone     ${s.entry.source?.name}  (${s.entry.key}: not in the folder, left alone; --prune removes it)`;
  }
};

// --- the run ----------------------------------------------------------------------------------

/** Options for one run. */
export interface RunOptions {
  readonly folder: string;
  /** The Studio album's slug (default: the folder's name, when it is one). */
  readonly album?: string | undefined;
  readonly track?: string | undefined;
  readonly shift?: string | undefined;
  readonly nearMinutes?: number | undefined;
  readonly nearKm?: number | undefined;
  readonly allowMissing?: boolean | undefined;
  readonly stripGps?: boolean | undefined;
  /** Removes the entries and files of photos gone from the folder. */
  readonly prune?: boolean | undefined;
  /** Only rereads the keywords of photos already uploaded into media.yaml; uploads nothing. */
  readonly tagsOnly?: boolean | undefined;
  /** The labels file with the tag lists (default content/labels.yaml). */
  readonly labelsYaml?: string | undefined;
  readonly credit?: string | undefined;
  readonly licence?: string | undefined;
  /** Answers every question with yes and asks for no alt text (it must then be in the alt file). */
  readonly yes?: boolean | undefined;
  /** A YAML or JSON map of file name to alt text, instead of asking. */
  readonly altFile?: string | undefined;
  readonly mediaYaml?: string | undefined;
  /** The list of retired files (default media-retired.yaml beside media.yaml). */
  readonly retiredYaml?: string | undefined;
  /** Today, for the day a file is retired (tests pass their own). */
  readonly now?: (() => Date) | undefined;
  /** Where the Studio albums are (default content/studio). */
  readonly studioDir?: string | undefined;
  /** Where files go (default: the driver MEDIA_DRIVER names, R2 or public/media/). */
  readonly storage?: Storage | undefined;
  readonly log?: (line: string) => void;
  readonly ask?: (question: string) => Promise<string>;
  /** The time zone lookup (tests pass their own). */
  readonly zoneAt?: (lat: number, lon: number) => string | undefined;
}

/** What one run did. */
export interface RunResult {
  readonly steps: readonly Step[];
  readonly repairs: readonly Repair[];
  readonly gaps: ReadonlyMap<string, readonly Field[]>;
  readonly uploaded: readonly string[];
  /** Files taken out of media.yaml and listed for --clean; none is deleted by a sync. */
  readonly retired: readonly string[];
}

// --- retired files ----------------------------------------------------------------------------

const RETIRED_HEADER = `# Files on the media host that media.yaml no longer names: a replaced photo's old version, or a
# pruned photo. A release built before the change may still show them, so they stay ${RETIRE_DAYS} days;
# then \`mise run web:setup --clean-media\` deletes them. web:setup --media writes this file.
`;

/** One retired file, and the day (YYYY-MM-DD) it was taken out of media.yaml. */
export interface RetiredFile {
  readonly file: string;
  readonly since: string;
}

/** Reads the retired list, or starts an empty one. */
const readRetired = (file: string): Document => {
  const doc = parseDocument(
    existsSync(file) ? readFileSync(file, "utf8") : `${RETIRED_HEADER}files: []\n`,
  );
  if (!isSeq(doc.get("files"))) doc.set("files", doc.createNode([]));
  return doc;
};

/** The retired list's entries, as nodes and as data. */
const retiredIn = (doc: Document): { node: YAMLMap; value: RetiredFile }[] => {
  // readRetired always leaves a list here.
  return (doc.get("files") as YAMLSeq).items.filter(isMap).map((node) => ({
    node,
    value: node.toJSON() as RetiredFile,
  }));
};

/** A day as the retired list writes it. */
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** Whether a file retired on a day has waited long enough to delete. */
const due = (since: string, now: Date): boolean =>
  now.getTime() - Date.parse(`${since}T00:00:00Z`) >= RETIRE_DAYS * MS_PER_DAY;

/**
 * Writes files as one step: each goes to a temporary file beside it first, and only once every
 * one is written are they renamed into place, so a failed write leaves them all as they were.
 */
const writeTogether = (files: readonly (readonly [string, Document])[]): void => {
  for (const [path, doc] of files) writeFileSync(`${path}.tmp`, doc.toString({ lineWidth: 0 }));
  for (const [path] of files) renameSync(`${path}.tmp`, path);
};

/** The entry a file makes: its size, version and source. */
export const entryFor = async (file: string, key: string, film: boolean): Promise<Entry> => {
  const sha256 = sha256Of(file);
  const common = {
    key,
    version: sha256.slice(0, VERSION_LENGTH),
    source: { name: basename(file), sha256 },
  };
  if (film) {
    const [t] = readTags([file]);
    // A phone films sideways and records the turn: the size people see is the turned one.
    const turned = SIDEWAYS.has(Number(t?.["Rotation"]));
    const [width, height] = [Number(t?.["ImageWidth"]), Number(t?.["ImageHeight"])];
    return {
      kind: "films",
      ...common,
      width: turned ? height : width,
      height: turned ? width : height,
    };
  }
  const meta = await sharp(file).rotate().metadata();
  const width = meta.autoOrient?.width ?? meta.width;
  const height = meta.autoOrient?.height ?? meta.height;
  return { kind: "images", ...common, width, height, widths: widthsFor(width) };
};

/** The fields the sizes always get from the original and its sidecar, so earlier repairs stay. */
const CARRIED: ReadonlySet<Field> = new Set(["time", "offset", "location"]);

/**
 * --tags-only (photo tags plan N-027): writes each uploaded photo's tags to media.yaml from its
 * keywords, and uploads and deletes nothing. The public files keep the keywords they had.
 */
const retag = async (
  o: RunOptions,
  r: {
    readonly steps: readonly Step[];
    readonly tagged: readonly Step[];
    readonly tagsOf: ReadonlyMap<string, PhotoTags | undefined>;
    readonly doc: Document;
    readonly media: string;
    readonly log: (line: string) => void;
    readonly ask: (question: string) => Promise<string>;
  },
): Promise<RunResult> => {
  const same = (a: PhotoTags | undefined, b: PhotoTags | undefined): boolean =>
    JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  const changes = r.tagged.flatMap((s) =>
    "entry" in s && "file" in s && !same(s.entry.tags, r.tagsOf.get(s.file))
      ? [{ entry: s.entry, tags: r.tagsOf.get(s.file) }]
      : [],
  );
  for (const s of r.steps)
    if (s.do === "add")
      r.log(`not yet  ${basename(s.file)}  (not uploaded: run without --tags-only)`);
  for (const c of changes) r.log(`retag    ${c.entry.key}  ${JSON.stringify(c.tags ?? {})}`);
  const result = { steps: r.steps, repairs: [], gaps: new Map(), uploaded: [], retired: [] };
  if (!changes.length) {
    r.log("Nothing to do: every uploaded photo's tags match its keywords.");
    return result;
  }
  if (
    !o.yes &&
    (await r.ask(`Update the tags of ${changes.length} photo(s)? [y/N] `)).toLowerCase() !== "y"
  )
    throw new Error("Stopped before changing anything");
  for (const c of changes) putEntry(r.doc, { ...c.entry, tags: c.tags });
  writeFileSync(r.media, r.doc.toString({ lineWidth: 0 }));
  r.log(`done     ${changes.length} photo(s) retagged; review and commit ${r.media}`);
  return result;
};

/** Syncs a folder with its Studio album: checks, repairs, sizes, uploads and records (N-028). */
export const run = async (o: RunOptions): Promise<RunResult> => {
  const log = o.log ?? ((line: string) => console.log(line));
  const ask = o.ask ?? prompt;
  const folder = resolve(o.folder);
  const studio = o.studioDir ?? STUDIO_DIR;
  const album = o.album ?? basename(folder);
  const albumFile = join(studio, `${album}.yaml`);
  if (!existsSync(albumFile))
    throw new Error(
      o.album
        ? `No Studio album "${album}" (${albumFile})`
        : `"${album}" is not a Studio album's slug: name the album with --album <slug>`,
    );
  const files = folderFiles(folder);
  if (!files.photos.length && !files.films.length)
    throw new Error(`No photos or films in ${folder}`);

  const media = o.mediaYaml ?? MEDIA_YAML;
  const doc = parseDocument(readFileSync(media, "utf8"));
  const albumDoc = parseDocument(readFileSync(albumFile, "utf8"));
  const retiredFile = o.retiredYaml ?? join(dirname(media), basename(RETIRED_YAML));
  const retiredDoc = readRetired(retiredFile);
  const now = (o.now ?? (() => new Date()))();
  const photosNode = albumDoc.get("photos");
  const albumPhotos = isSeq(photosNode)
    ? photosNode.items.map((it) => String(isScalar(it) ? it.value : it))
    : [];
  const storage = o.storage ?? storageFromEnv();
  const bucket = new Set(await storage.list(albumPrefix(album)));
  const retiredNode = albumDoc.get("retired");
  const retired = isSeq(retiredNode)
    ? retiredNode.items.map((it) => Number(isScalar(it) ? it.value : it))
    : [];
  const steps = plan(album, files, doc, albumPhotos, bucket, sha256Of, retired);

  // Tags from Lightroom's keywords (photo tags plan N-021, N-026): for what is added or replaced,
  // or with --tags-only for every photo already uploaded. An unknown keyword stops the run.
  const lists = readTagLists(o.labelsYaml);
  const tagged = steps.filter((s) =>
    o.tagsOnly
      ? s.do === "skip" || s.do === "replace" || s.do === "missing"
      : s.do === "add" || s.do === "replace",
  );
  const keywords = readKeywords(tagged.map((s) => ("file" in s ? s.file : "")).filter(Boolean));
  const tagsOf = new Map<string, PhotoTags | undefined>();
  const problems: string[] = [];
  for (const [file, kws] of keywords) {
    const r = tagsFrom(kws, lists);
    tagsOf.set(file, r.tags);
    problems.push(...r.problems.map((p) => `${basename(file)}: ${p}`));
  }
  for (const p of problems) log(`keyword  ${p}`);
  if (problems.length)
    throw new Error(
      `${problems.length} keyword(s) can't be filed as tags: fix them, then run again`,
    );
  if (o.tagsOnly) return retag(o, { steps, tagged, tagsOf, doc, media, log, ask });

  // Check and repair only what is added or replaced.
  const changing = steps.filter((s) => s.do === "add" || s.do === "replace");
  const photoFiles = changing.filter((s) => !files.films.includes(s.file)).map((s) => s.file);
  const photos = readPhotos(photoFiles);
  const repairs = photos.length
    ? repair(photos, {
        shift: o.shift,
        nearMinutes: o.nearMinutes,
        nearKm: o.nearKm,
        zoneAt: o.zoneAt ?? zoneAt(photoFiles[0] as string),
        track: o.track ? trackPositions(resolve(o.track)) : undefined,
      })
    : [];
  const missing = new Map(
    photos
      .map((p) => [p.file, gaps(p, { stripGps: o.stripGps })] as const)
      .filter(([, g]) => g.length),
  );

  log(
    `album ${album}: ${files.photos.length} photo(s), ${files.films.length} film(s) in the folder`,
  );
  for (const s of steps) log(describe(s, o.prune));
  for (const r of repairs)
    log(`repair   ${basename(r.file)}  ${r.field} = ${r.value}  (${r.rule})`);
  for (const [f, g] of missing) log(`gap      ${basename(f)}  ${g.join(", ")}`);
  const waiting = retiredIn(retiredDoc).filter((r) => due(r.value.since, now)).length;
  if (waiting)
    log(
      `note     ${waiting} retired file(s) are past ${RETIRE_DAYS} days: mise run web:setup --clean-media deletes them`,
    );
  if (missing.size && !o.allowMissing)
    throw new Error(`${missing.size} photo(s) still have gaps: fix them, or pass --allow-missing`);
  const work = steps.filter((s) => s.do !== "skip" && (s.do !== "gone" || o.prune));
  // Photos uploaded before previews existed get one from their file, with nothing uploaded (N-037).
  const unpreviewed = steps.filter(
    (s): s is Extract<Step, { do: "skip" | "missing" }> =>
      (s.do === "skip" || s.do === "missing") && s.entry.kind === "images" && !s.entry.preview,
  );
  for (const s of unpreviewed) log(`preview  ${basename(s.file)}  (${s.entry.key})`);
  if (!work.length && !unpreviewed.length) {
    log("Nothing to do: the album matches the folder.");
    return { steps, repairs, gaps: missing, uploaded: [], retired: [] };
  }
  const count = work.length + unpreviewed.length;
  if (!o.yes && (await ask(`Go ahead with ${count} change(s)? [y/N] `)).toLowerCase() !== "y")
    throw new Error("Stopped before changing anything");

  const repaired = new Map<string, Set<Field>>();
  for (const r of repairs) repaired.set(r.file, (repaired.get(r.file) ?? new Set()).add(r.field));
  for (const p of photos) writeSidecar(p, repaired.get(p.file) ?? new Set());
  const all = new Map(readPhotos(files.photos).map((p) => [p.file, p]));

  const alts = o.altFile
    ? (parseDocument(readFileSync(o.altFile, "utf8")).toJS() as Record<string, string>)
    : {};
  const altFor = async (file: string): Promise<string> => {
    const given = alts[basename(file)];
    if (given) return given;
    if (o.yes) throw new Error(`No alt text for ${basename(file)}: add it to the alt file`);
    const a = (await ask(`Alt text for ${basename(file)}: `)).trim();
    if (!a) throw new Error(`${basename(file)} needs alt text`);
    return a;
  };

  // Every alt text before the first upload, so the run doesn't stop halfway to ask.
  const altOf = new Map<string, string>();
  /* oxlint-disable no-await-in-loop -- one question at a time */
  for (const s of work) if (s.do === "add") altOf.set(s.file, await altFor(s.file));
  /* oxlint-enable no-await-in-loop */

  const tmp = mkdtempSync(join(tmpdir(), "media-"));
  const uploaded: string[] = [];
  const retiredFiles: string[] = [];
  const put = async (key: string, file: string, type: string): Promise<void> => {
    await storage.put(key, { path: file }, type);
    uploaded.push(key);
    log(`upload   ${key}`);
  };
  /** Lists an old entry's files for --clean: the live site may still name them. */
  const retire = (e: Entry): void => {
    const list = retiredDoc.get("files") as YAMLSeq;
    list.flow = false;
    for (const file of filesOf(e)) {
      list.add(retiredDoc.createNode({ file, since: dayOf(now) }, { flow: true }));
      retiredFiles.push(file);
      log(`retire   ${file}`);
    }
  };
  /** Makes and uploads an entry's files, only those in `only` when given. */
  /* oxlint-disable no-await-in-loop -- one size at a time keeps memory and the log in order */
  const upload = async (file: string, e: Entry, only?: ReadonlySet<string>): Promise<void> => {
    const want = (f: string): boolean => !only || only.has(f);
    if (e.kind === "films") {
      const poster = join(tmp, "poster.jpg");
      if (want(filmFile(e.key, e.version as string)))
        await put(filmFile(e.key, e.version as string), file, "video/mp4");
      if (want(posterFile(e.key, e.version as string))) {
        await makePoster(file, e.width, poster);
        await put(posterFile(e.key, e.version as string), poster, "image/jpeg");
      }
      return;
    }
    const p = all.get(file) as Photo;
    for (const w of e.widths ?? []) {
      const name = imageFile(e.key, e.version as string, w);
      if (!want(name)) continue;
      const out = join(tmp, `${w}.webp`);
      await makeSize(p, w, out, CARRIED, o.stripGps);
      await put(name, out, "image/webp");
    }
  };
  /* oxlint-enable no-await-in-loop */

  /* oxlint-disable no-await-in-loop -- one file at a time, in order, so a failure stops the run where it is */
  try {
    for (const s of work) {
      if (s.do === "add") {
        const e = await entryFor(s.file, s.key, s.film);
        const named: Entry = {
          ...e,
          taken: s.film ? undefined : takenOf(all.get(s.file)),
          preview: s.film ? undefined : await makePreview(s.file),
          tags: tagsOf.get(s.file),
          alt: altOf.get(s.file),
          credit: o.credit ?? DEFAULT_CREDIT,
          licence: o.licence ?? DEFAULT_LICENCE,
        };
        await upload(s.file, named);
        putEntry(doc, named);
        if (s.film) {
          const filmNode = albumDoc.get("film");
          if (!isMap(filmNode)) log(`note     add a film: block to ${albumFile} for ${s.key}`);
        } else if (!albumPhotos.includes(s.key)) {
          // Read the list each time: an album with none gets one from its first photo.
          const list = albumDoc.get("photos");
          if (isSeq(list)) list.add(albumDoc.createNode(s.key));
          else albumDoc.set("photos", albumDoc.createNode([s.key]));
          albumPhotos.push(s.key);
        }
      } else if (s.do === "replace") {
        const e = {
          ...(await entryFor(s.file, s.entry.key, s.entry.kind === "films")),
          taken: s.entry.kind === "films" ? undefined : takenOf(all.get(s.file)),
          preview: s.entry.kind === "films" ? undefined : await makePreview(s.file),
          tags: tagsOf.get(s.file),
        };
        await upload(s.file, e);
        putEntry(doc, e);
        retire(s.entry);
      } else if (s.do === "missing") {
        await upload(s.file, s.entry, new Set(s.absent));
      } else if (s.do === "gone") {
        retire(s.entry);
        dropEntry(doc, s.entry.kind, s.entry.key);
        // Its number is retired, so no later photo takes its address (N-062).
        if (s.entry.kind === "images") {
          retired.push(numberOf(s.entry.key));
          albumDoc.set(
            "retired",
            albumDoc.createNode(
              [...new Set(retired)].toSorted((a, b) => a - b),
              { flow: true },
            ),
          );
        }
        const list = albumDoc.get("photos");
        if (isSeq(list))
          list.items = list.items.filter((it) => !(isScalar(it) && it.value === s.entry.key));
      }
      // Record each step as it ends, the three files together, so a run that stops halfway leaves
      // them agreeing with each other and with the bucket.
      writeTogether([
        [media, doc],
        [albumFile, albumDoc],
        ...(retiredFiles.length ? [[retiredFile, retiredDoc] as const] : []),
      ]);
    }
    for (const s of unpreviewed) putEntry(doc, { ...s.entry, preview: await makePreview(s.file) });
    if (unpreviewed.length) writeTogether([[media, doc]]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  /* oxlint-enable no-await-in-loop */
  log(
    `done     ${uploaded.length} uploaded, ${retiredFiles.length} retired; review and commit ${[media, albumFile, ...(retiredFiles.length ? [retiredFile] : [])].join(", ")}`,
  );
  return { steps, repairs, gaps: missing, uploaded, retired: retiredFiles };
};

/** Options for `--clean`. */
export interface CleanOptions {
  readonly mediaYaml?: string | undefined;
  readonly retiredYaml?: string | undefined;
  readonly storage?: Storage | undefined;
  readonly now?: (() => Date) | undefined;
  readonly yes?: boolean | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly ask?: (question: string) => Promise<string>;
}

/**
 * `--clean`: deletes each retired file listed at least 30 days ago from the media host, and takes
 * it off the list. A file media.yaml names again (the same photo uploaded back) is taken off the
 * list and kept.
 *
 * @returns The files deleted.
 */
export const clean = async (o: CleanOptions = {}): Promise<string[]> => {
  const log = o.log ?? ((line: string) => console.log(line));
  const ask = o.ask ?? prompt;
  const mediaYaml = o.mediaYaml ?? MEDIA_YAML;
  const file = o.retiredYaml ?? join(dirname(mediaYaml), basename(RETIRED_YAML));
  const doc = readRetired(file);
  const media = parseDocument(readFileSync(mediaYaml, "utf8"));
  const named = new Set(
    [...entriesIn(media, "images", ""), ...entriesIn(media, "films", "")].flatMap(filesOf),
  );
  const now = (o.now ?? (() => new Date()))();
  const all = retiredIn(doc);
  const expired = all.filter((r) => due(r.value.since, now));
  const doomed = expired.map((r) => r.value.file).filter((f) => !named.has(f));
  for (const r of expired)
    log(
      named.has(r.value.file)
        ? `keep     ${r.value.file}  (media.yaml names it again)`
        : `delete   ${r.value.file}  (retired ${r.value.since})`,
    );
  log(`${all.length - expired.length} retired file(s) are under ${RETIRE_DAYS} days old`);
  if (!expired.length) {
    log("Nothing to clean.");
    return [];
  }
  if (
    !o.yes &&
    (await ask(`Delete ${doomed.length} file(s) from the media host? [y/N] `)).toLowerCase() !== "y"
  )
    throw new Error("Stopped before changing anything");
  const storage = o.storage ?? storageFromEnv();
  // Delete first, then take them off the list: a run that stops halfway is simply run again.
  /* oxlint-disable no-await-in-loop -- one file at a time, so a failure stops where it is */
  for (const f of doomed) await storage.delete(f);
  /* oxlint-enable no-await-in-loop */
  const list = doc.get("files") as YAMLSeq;
  list.items = all.filter((r) => !expired.includes(r)).map((r) => r.node);
  writeTogether([[file, doc]]);
  log(`done     ${doomed.length} deleted; review and commit ${file}`);
  return doomed;
};

/** Options for `--previews`. */
export interface PreviewOptions {
  readonly mediaYaml?: string | undefined;
  /** Where photos kept in the repo are (default src/assets/photos). */
  readonly photosDir?: string | undefined;
  /** The media host (default PUBLIC_MEDIA_BASE, else the site's). */
  readonly mediaBase?: string | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

/**
 * `--previews` (media N-037): gives every photo in media.yaml that has no preview one, from its
 * file in src/assets/photos (`site/<name>`) or else the smallest size on the media host. It
 * uploads nothing, and skips placeholders and YouTube thumbnails.
 *
 * @returns The keys that got a preview.
 */
export const previews = async (o: PreviewOptions = {}): Promise<string[]> => {
  const log = o.log ?? ((line: string) => console.log(line));
  const media = o.mediaYaml ?? MEDIA_YAML;
  const photosDir = o.photosDir ?? "src/assets/photos";
  const base = o.mediaBase ?? (process.env["PUBLIC_MEDIA_BASE"] || siteConfig.media);
  const fetcher = o.fetch ?? fetch;
  const doc = parseDocument(readFileSync(media, "utf8"));
  const list = doc.get("images");
  if (!isSeq(list)) throw new Error(`${MEDIA_YAML} has no images list`);
  const kept = existsSync(photosDir) ? readdirSync(photosDir) : [];
  const done: string[] = [];
  /* oxlint-disable no-await-in-loop -- one photo at a time keeps the log in order */
  for (const it of list.items) {
    const e = (it as YAMLMap).toJSON() as Omit<Entry, "kind">;
    if (e.placeholder || e.preview || e.key.startsWith("yt-")) continue;
    const name = e.key.startsWith("site/") ? e.key.slice("site/".length) : undefined;
    const local = kept.find((f) => name && f.replace(/\.\w+$/, "") === name);
    let input: string | Uint8Array;
    if (local) input = join(photosDir, local);
    else if (e.version && e.widths?.length) {
      const url = new URL(imageFile(e.key, e.version, Math.min(...e.widths)), base).href;
      const res = await fetcher(url);
      if (!res.ok) throw new Error(`${url} answered ${res.status}`);
      input = new Uint8Array(await res.arrayBuffer());
    } else {
      log(`skip     ${e.key}  (no file here or on the media host)`);
      continue;
    }
    (it as YAMLMap).set("preview", await makePreview(input));
    log(`preview  ${e.key}`);
    done.push(e.key);
  }
  /* oxlint-enable no-await-in-loop */
  if (!done.length) {
    log("Nothing to do: every photo has a preview.");
    return done;
  }
  writeFileSync(media, doc.toString({ lineWidth: 0 }));
  log(`done     ${done.length} preview(s); review and commit ${media}`);
  return done;
};

/** Asks one question on the terminal. */
/* v8 ignore next -- the real terminal; tests pass their own ask */
const prompt = async (question: string): Promise<string> => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
};

/** Reads the command line: `<folder> [--track f] [--shift ±HH:MM] ...`. */
export const parseArgs = (argv: readonly string[]): RunOptions => {
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith("--")) {
      rest.push(a);
      continue;
    }
    const [name, inline] = a.slice(2).split("=", 2) as [string, string | undefined];
    const boolean = ["allow-missing", "strip-gps", "prune", "tags-only", "yes", "clean"].includes(
      name,
    );
    flags.set(name, inline ?? (boolean ? true : (argv[++i] ?? "")));
  }
  const text = (k: string): string | undefined => {
    const v = flags.get(k);
    return typeof v === "string" && v ? v : undefined;
  };
  const num = (k: string): number | undefined =>
    text(k) === undefined ? undefined : Number(text(k));
  const folder = rest[0] ?? text("media");
  if (!folder)
    throw new Error(
      "usage: web:setup --media <folder> [--album slug] [--track file.gpx] [--shift ±HH:MM] [--allow-missing] [--strip-gps] [--prune] [--yes], or web:setup --clean-media",
    );
  return {
    folder,
    album: text("album"),
    track: text("track"),
    shift: text("shift"),
    nearMinutes: num("near-minutes"),
    nearKm: num("near-km"),
    allowMissing: flags.has("allow-missing"),
    stripGps: flags.has("strip-gps"),
    prune: flags.has("prune"),
    tagsOnly: flags.has("tags-only"),
    credit: text("credit"),
    licence: text("licence"),
    yes: flags.has("yes"),
    altFile: text("alt-file"),
  };
};

/** The command line: syncs, or prints the error. Returns the exit code. */
export const cli = async (
  argv: readonly string[],
  sync: typeof run = run,
  backfill: typeof previews = previews,
  sweep: typeof clean = clean,
): Promise<number> => {
  try {
    if (argv.includes("--previews")) await backfill();
    else if (argv.includes("--clean")) await sweep({ yes: argv.includes("--yes") });
    else await sync(parseArgs(argv));
    return 0;
  } catch (e: unknown) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await cli(process.argv.slice(2));
