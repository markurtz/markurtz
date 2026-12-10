// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Adds photos and films to the site (media plan N-023 to N-026): `mise run web:setup --media
 * <folder>`, or `node .config/mise/tasks/web/lib/media.ts <folder> [options]`.
 *
 * For a folder of photos (JPEG, HEIC, TIFF, PNG or WebP) and films (MP4), in order:
 *
 * 1. Checks each photo for its camera, lens, capture time, time zone offset and location (N-025).
 * 2. Repairs what it reasonably can (N-026), writing each repair to a sidecar `<name>.xmp` next to
 *    the original and never touching the original:
 *    - `--shift <±HH:MM>` first moves every capture time by one offset (a camera left on home
 *      time), so the rules below match the real moment.
 *    - `--track <file.gpx>` geotags each photo with no location from the GPS track, by capture time.
 *    - A photo with no location between two photos with one, at most `--near-minutes` (30) apart
 *      and `--near-km` (2) apart, gets their midpoint.
 *    - A photo with no capture time in a numbered sequence gets a time between its neighbors.
 *    - A photo with no offset gets the one its location's time zone had on that date.
 * 3. Lists every repair and every gap left, stops on any gap unless `--allow-missing`, and asks
 *    before it uploads (`--yes` skips the question).
 * 4. Makes WebP at 480, 960, 1600 and 2400 px wide (never wider than the original) with sharp,
 *    keeping the original's EXIF and XMP plus the repairs in every size; `--strip-gps` removes the
 *    location from the sizes instead, for a one-off private photo.
 * 5. For a film, uploads the MP4 and makes its poster from a still beside it (`<name>.jpg`), or
 *    from the film's first frame when ffmpeg is installed.
 * 6. Uploads through storage.ts (the R2 bucket when MEDIA_DRIVER=r2, else public/media/), adding
 *    only: a key already there stops the run.
 * 7. Writes each file's entry in content/media.yaml (width, height, widths, alt, credit and a
 *    licence that defaults to CC BY-NC 4.0), replacing a placeholder with the same key.
 *
 * The bucket's settings come from Mark's own .env, never from CI: MEDIA_DRIVER=r2, R2_ACCOUNT_ID,
 * R2_BUCKET (markurtz-media), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and PUBLIC_MEDIA_BASE, from
 * the bucket-scoped token DEVELOPING.md describes. R2_CLIENT_BUCKET is for 0.2's private galleries
 * and isn't read here.
 *
 * @module
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import sharp from "sharp";
import { isMap, isSeq, parseDocument, type Document } from "yaml";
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
/** WebP quality for every size. */
const WEBP_QUALITY = 82;
/** Poster JPEG quality. */
const POSTER_QUALITY = 82;
const PHOTO_EXT = new Set([".jpg", ".jpeg", ".heic", ".heif", ".tif", ".tiff", ".png", ".webp"]);
const FILM_EXT = new Set([".mp4"]);
const STILL_EXT = [".jpg", ".jpeg", ".png", ".webp"];
const EARTH_KM = 6371;
const MS_PER_MINUTE = 60_000;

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
    [p.lat, p.lon] = [round6((a[0] + b[0]) / 2), round6((a[1] + b[1]) / 2)];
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
    if (!before || !after) continue;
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

/** A film's poster: the still beside it, or its first frame through ffmpeg. */
export const makePoster = async (film: string, width: number, out: string): Promise<void> => {
  const stem = film.slice(0, -extname(film).length);
  const still = STILL_EXT.map((e) => stem + e).find((f) => existsSync(f));
  let source = still;
  if (!source) {
    const frame = join(mkdtempSync(join(tmpdir(), "poster-")), "frame.png");
    const r = spawnSync("ffmpeg", ["-v", "error", "-i", film, "-frames:v", "1", frame]);
    if (r.status !== 0 || !existsSync(frame))
      throw new Error(
        `${basename(film)} needs a poster: put a still named ${basename(stem)}.jpg beside it, or install ffmpeg`,
      );
    source = frame;
  }
  await sharp(source)
    .rotate()
    .resize({ width })
    .jpeg({ quality: POSTER_QUALITY, mozjpeg: true })
    .toFile(out);
};

// --- media.yaml -------------------------------------------------------------------------------

/** One new entry in media.yaml. */
export interface Entry {
  readonly kind: "images" | "films";
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly widths?: readonly number[];
  readonly alt: string;
  readonly credit: string;
  readonly licence: string;
}

/**
 * Adds entries to media.yaml's text, keeping its comments: a placeholder with the same key is
 * replaced in place; a real entry with the same key stops the run (the helper only adds, N-041).
 */
export const writeEntries = (text: string, entries: readonly Entry[]): string => {
  const doc: Document = parseDocument(text);
  for (const e of entries) {
    const list = doc.get(e.kind);
    if (!isSeq(list)) throw new Error(`${MEDIA_YAML} has no ${e.kind} list`);
    const { kind: _kind, ...fields } = e;
    const node = doc.createNode(fields.widths ? fields : { ...fields, widths: undefined });
    const at = list.items.findIndex((it) => isMap(it) && it.get("key") === e.key);
    if (at >= 0) {
      const old = list.items[at];
      if (!(isMap(old) && old.get("placeholder") === true))
        throw new Error(
          `${e.key} is already in ${MEDIA_YAML} with a real file: give the new one a new key`,
        );
      list.items[at] = node;
    } else list.items.push(node);
  }
  return doc.toString({ lineWidth: 0 });
};

// --- the run ----------------------------------------------------------------------------------

/** Options for one run. */
export interface RunOptions {
  readonly folder: string;
  /** The key prefix: `<prefix>-<n>` (default: the folder's name). */
  readonly key?: string | undefined;
  /** The first number (default 1). */
  readonly start?: number | undefined;
  readonly track?: string | undefined;
  readonly shift?: string | undefined;
  readonly nearMinutes?: number | undefined;
  readonly nearKm?: number | undefined;
  readonly allowMissing?: boolean | undefined;
  readonly stripGps?: boolean | undefined;
  readonly credit?: string | undefined;
  readonly licence?: string | undefined;
  /** Answers every question with yes and asks for no alt text (it must then be in the alt file). */
  readonly yes?: boolean | undefined;
  /** A YAML or JSON map of file name to alt text, instead of asking. */
  readonly altFile?: string | undefined;
  readonly mediaYaml?: string | undefined;
  /** Where files go (default: the driver MEDIA_DRIVER names, R2 or public/media/). */
  readonly storage?: Storage | undefined;
  readonly log?: (line: string) => void;
  readonly ask?: (question: string) => Promise<string>;
  /** The time zone lookup (tests pass their own). */
  readonly zoneAt?: (lat: number, lon: number) => string | undefined;
}

/** What one run did. */
export interface RunResult {
  readonly repairs: readonly Repair[];
  readonly gaps: ReadonlyMap<string, readonly Field[]>;
  readonly uploaded: readonly string[];
  readonly entries: readonly Entry[];
}

/** Checks, repairs, sizes, uploads and records a folder. */
export const run = async (o: RunOptions): Promise<RunResult> => {
  const log = o.log ?? ((line: string) => console.log(line));
  const folder = resolve(o.folder);
  const files = readdirSync(folder)
    .filter((f) => !f.startsWith("."))
    .map((f) => join(folder, f))
    .toSorted((a, b) => (sequenceOf(a) ?? 0) - (sequenceOf(b) ?? 0) || a.localeCompare(b));
  const films = files.filter((f) => FILM_EXT.has(extname(f).toLowerCase()));
  const filmStills = new Set(
    films.flatMap((f) => STILL_EXT.map((e) => f.slice(0, -extname(f).length) + e)),
  );
  const photoFiles = files.filter(
    (f) => PHOTO_EXT.has(extname(f).toLowerCase()) && !filmStills.has(f),
  );
  if (!photoFiles.length && !films.length) throw new Error(`No photos or films in ${folder}`);

  // 1-2. Check and repair.
  const photos = readPhotos(photoFiles);
  const repairs = repair(photos, {
    shift: o.shift,
    nearMinutes: o.nearMinutes,
    nearKm: o.nearKm,
    zoneAt: o.zoneAt ?? zoneAt(photoFiles[0] ?? films[0] ?? ""),
    track: o.track ? trackPositions(resolve(o.track)) : undefined,
  });
  const missing = new Map(
    photos
      .map((p) => [p.file, gaps(p, { stripGps: o.stripGps })] as const)
      .filter(([, g]) => g.length),
  );

  // 3. List them, and stop on a gap unless let through.
  for (const r of repairs) log(`repair  ${basename(r.file)}  ${r.field} = ${r.value}  (${r.rule})`);
  for (const [f, g] of missing) log(`missing ${basename(f)}  ${g.join(", ")}`);
  if (missing.size && !o.allowMissing)
    throw new Error(`${missing.size} photo(s) still have gaps: fix them, or pass --allow-missing`);
  const ask = o.ask ?? prompt;
  if (
    !o.yes &&
    (
      await ask(`Write ${repairs.length} repair(s) to sidecars and upload? [y/N] `)
    ).toLowerCase() !== "y"
  )
    throw new Error("Stopped before writing anything");
  const repaired = new Map<string, Set<Field>>();
  for (const r of repairs) repaired.set(r.file, (repaired.get(r.file) ?? new Set()).add(r.field));
  for (const p of photos) writeSidecar(p, repaired.get(p.file) ?? new Set());

  // Keys and words.
  const prefix = o.key ?? basename(folder);
  const start = o.start ?? 1;
  const media = o.mediaYaml ?? MEDIA_YAML;
  const alts = o.altFile
    ? (parseDocument(readFileSync(o.altFile, "utf8")).toJS() as Record<string, string>)
    : {};
  const items = [
    ...films.map((f) => ({ file: f, film: true })),
    ...photoFiles.map((f) => ({ file: f, film: false })),
  ];
  const keyOf = new Map(
    items.map((it, i) => [
      it.file,
      it.film
        ? `${prefix}-film${films.length > 1 ? `-${i + 1}` : ""}`
        : `${prefix}-${start + i - films.length}`,
    ]),
  );
  const altFor = async (file: string): Promise<string> => {
    const given = alts[basename(file)];
    if (given) return given;
    if (o.yes) throw new Error(`No alt text for ${basename(file)}: add it to the alt file`);
    const a = (await ask(`Alt text for ${basename(file)}: `)).trim();
    if (!a) throw new Error(`${basename(file)} needs alt text`);
    return a;
  };

  // 4-6. Sizes, films and uploads.
  const storage = o.storage ?? storageFromEnv();
  const work = mkdtempSync(join(tmpdir(), "media-"));
  const uploaded: string[] = [];
  const entries: Entry[] = [];
  const put = async (key: string, file: string, type: string): Promise<void> => {
    if (await storage.has(key))
      throw new Error(`${key} is already in ${storage.name}: the helper only adds`);
    await storage.put(key, readFileSync(file), type);
    uploaded.push(key);
    log(`upload  ${key}`);
  };
  /* oxlint-disable no-await-in-loop -- one file at a time, in order, so a failure stops the run where it is */
  try {
    for (const film of films) {
      const key = keyOf.get(film) as string;
      const [t] = readTags([film]);
      const width = Number(t?.["ImageWidth"]);
      const height = Number(t?.["ImageHeight"]);
      const poster = join(work, `${key}-poster.jpg`);
      await makePoster(film, width, poster);
      await put(`${key}.mp4`, film, "video/mp4");
      await put(`${key}-poster.jpg`, poster, "image/jpeg");
      entries.push({
        kind: "films",
        key,
        width,
        height,
        alt: await altFor(film),
        credit: o.credit ?? DEFAULT_CREDIT,
        licence: o.licence ?? DEFAULT_LICENCE,
      });
    }
    for (const p of photos) {
      const key = keyOf.get(p.file) as string;
      const meta = await sharp(p.file).rotate().metadata();
      const width = meta.autoOrient?.width ?? meta.width ?? p.width;
      const height = meta.autoOrient?.height ?? meta.height ?? p.height;
      const widths = widthsFor(width);
      const alt = await altFor(p.file);
      for (const w of widths) {
        const out = join(work, `${key}-${w}.webp`);
        await makeSize(p, w, out, repaired.get(p.file) ?? new Set(), o.stripGps);
        await put(`${key}-${w}.webp`, out, "image/webp");
      }
      entries.push({
        kind: "images",
        key,
        width,
        height,
        widths,
        alt,
        credit: o.credit ?? DEFAULT_CREDIT,
        licence: o.licence ?? DEFAULT_LICENCE,
      });
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  /* oxlint-enable no-await-in-loop */

  // 7. Record them.
  writeFileSync(media, writeEntries(readFileSync(media, "utf8"), entries));
  log(`wrote   ${entries.length} entr${entries.length === 1 ? "y" : "ies"} to ${media}`);
  return { repairs, gaps: missing, uploaded, entries };
};

/** Asks one question on the terminal. */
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
    const boolean = ["allow-missing", "strip-gps", "yes"].includes(name);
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
      "usage: web:setup --media <folder> [--track file.gpx] [--shift ±HH:MM] [--allow-missing] [--strip-gps]",
    );
  return {
    folder,
    key: text("key"),
    start: num("start"),
    track: text("track"),
    shift: text("shift"),
    nearMinutes: num("near-minutes"),
    nearKm: num("near-km"),
    allowMissing: flags.has("allow-missing"),
    stripGps: flags.has("strip-gps"),
    credit: text("credit"),
    licence: text("licence"),
    yes: flags.has("yes"),
    altFile: text("alt-file"),
  };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(parseArgs(process.argv.slice(2))).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
}
