// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A picture's web copies: WebP at the site's widths (never wider than the picture) and a blurred
 * preview; and for a picture exported with HDR (a JPEG with a gain map), an HDR copy of each width
 * too, a JPEG that keeps the gain map, which HDR screens get in the site's large views. Every copy starts with no metadata at all; what the site shows is written back: the
 * camera, lens and exposure, the time and its zone, the town, state and country, the words, the
 * tags, who made it and its rights, and the software it was edited in. So GPS, serial numbers,
 * the owner's name, the edit history, face regions and street lines never leave the Mac.
 *
 * Copies keep the picture's color profile when it is sRGB or Display P3 (none counts as sRGB);
 * a wider or other one, such as Adobe RGB or ProPhoto, is turned into Display P3, under a way of
 * making of its own so only those pictures take a new version.
 *
 * HEIC is turned into a JPEG with macOS's `sips` first; sharp can't read it. That JPEG has no gain
 * map, so a HEIC's copies are SDR: only a JPEG keeps its HDR.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, openSync, readSync } from "node:fs";
import { extname, join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { PREVIEW_MAX_BYTES } from "@markurtz/media-contract/files";
import { isPet, tagLeaf, TAG_GROUPS, type Tags } from "@markurtz/media-contract/tags";
import type { Facts } from "../../meta/facts.ts";
import { exifDate, hundredthsOf } from "../../meta/times.ts";
import type { ExifTool } from "../../shared/exiftool.ts";
import { siteColor, type Space } from "./color.ts";

const run = promisify(execFile);

// sharp 0.35 has gain-map JPEG output, still marked experimental, but its types don't name it
// yet: these are the two methods as its docs give them.
declare module "sharp" {
  interface Sharp {
    /**
     * Resizes the picture and its gain map apart and joins them again: JPEG in and out only, and
     * of the JPEG options only `quality` counts.
     */
    keepGainMap(): Sharp;
    /** Makes a new gain map from the picture as it is after the other steps: JPEG out only. */
    withGainMap(): Sharp;
  }
}

/** The widths the site asks for. */
export const WIDTHS = [480, 960, 1600, 2400] as const;

/** The WebP quality of every web copy. */
export const QUALITY = 82;

/**
 * How web copies are made. A new way gives every picture a new version, so a rerun remakes
 * them under new addresses and the year-long cache stays right.
 */
export const MADE = `webp-q${QUALITY}-published-facts-only`;

/** The JPEG quality of an HDR copy. */
export const HDR_QUALITY = 85;

/**
 * How an HDR picture's copies are made: the WebP set and a gain-map JPEG of each width. Its own
 * way, so only HDR pictures take a new version and SDR pictures keep theirs.
 */
export const MADE_HDR = `${MADE}+hdr-jpeg-q${HDR_QUALITY}-gain-map`;

/**
 * What a picture's way of making copies adds when its profile is wider than Display P3, or another
 * one: its copies are turned into Display P3. Its own way, so only those pictures take a new
 * version; sRGB and Display P3 pictures keep theirs, their copies being made as before.
 */
export const MADE_P3 = "+display-p3";

/** How a picture's copies are made: as HDR, and turned into Display P3. */
export interface How {
  /** Make HDR copies too: the picture is a JPEG with a gain map. */
  readonly hdr?: boolean | undefined;
  /** Its profile is wider than Display P3, or another one: turn the copies into Display P3. */
  readonly wide?: boolean | undefined;
  /** Stops a conversion in flight when the run is stopped. */
  readonly signal?: AbortSignal | undefined;
}

/** How many hex characters a version takes. */
const VERSION_LENGTH = 8;

/** A picture's version: from its fingerprint and the way its copies are made. */
export const versionFor = (fingerprint: string, made = MADE): string =>
  createHash("sha256").update(`${fingerprint}\n${made}`).digest("hex").slice(0, VERSION_LENGTH);

/**
 * The version a file's copies get when sent again by force over the version they have: another
 * one, so browsers and the CDN, which keep each address for good, fetch the new copies. Each force
 * goes one further along the chain from the made version, never back to an address used before.
 */
export const againOf = (version: string): string => versionFor(version, "sent again");

/**
 * How many forces over one file's copies are still known as its version. Past it the chain is
 * forgotten: the file shows as changed and its next send starts again from the made version, an
 * address used 257 forces before, which no cache keeps that long in practice.
 */
export const MOST_FORCES = 256;

/** Whether a kept version is the made one, or that sent again by force up to {@link MOST_FORCES} times. */
export const forcedFrom = (kept: string, made: string): boolean => {
  let version = made;
  for (let n = 0; n <= MOST_FORCES; n += 1) {
    if (kept === version) return true;
    version = againOf(version);
  }
  return false;
};

/** The widths a picture gets: the site's, never wider than the picture itself. */
export const widthsFor = (width: number): number[] => {
  const fit = WIDTHS.filter((w) => w <= width);
  return fit.length ? fit : [width];
};

/** How wide a blurred preview is, in pixels. */
const PREVIEW_WIDTH = 16;

/** The qualities a preview tries, best first, until one fits. */
const PREVIEW_QUALITIES = [50, 30, 10] as const;

/**
 * A picture's blurred preview: a 16-pixel-wide WebP with no metadata, as a data URI the record
 * keeps and every page shows while the picture loads.
 *
 * @throws When even the smallest preview is too big.
 */
export const makePreview = async (
  input: string,
  sizes: readonly number[] = PREVIEW_QUALITIES,
): Promise<string> => {
  for (const quality of sizes) {
    // oxlint-disable-next-line no-await-in-loop -- the next quality is tried only when this one is too big
    const webp = await sharp(input)
      .autoOrient()
      .resize({ width: PREVIEW_WIDTH })
      .webp({ quality })
      .toBuffer();
    if (webp.length <= PREVIEW_MAX_BYTES)
      return `data:image/webp;base64,${webp.toString("base64")}`;
  }
  throw new Error(`a preview of ${input} takes more than ${PREVIEW_MAX_BYTES} bytes`);
};

/** A picture's size as it is shown, turned the way its orientation says. */
export const sizeOf = async (file: string): Promise<{ width: number; height: number }> => {
  const m = await sharp(file).metadata();
  return { width: m.autoOrient.width, height: m.autoOrient.height };
};

/**
 * Whether a picture was exported with HDR: a JPEG with a gain map (ISO 21496-1, as Lightroom and
 * Ultra HDR write it). Any other picture, an HDR HEIC or AVIF among them, is SDR here.
 */
export const hasGainMap = async (file: string): Promise<boolean> => {
  if (!/^\.jpe?g$/i.test(extname(file))) return false;
  try {
    return (await sharp(file).metadata()).gainMap !== undefined;
  } catch {
    return false;
  }
};

/** Whether a picture needs turning into a JPEG before sharp reads it. */
export const needsSips = (file: string): boolean => /^\.hei[cf]$/i.test(extname(file));

/**
 * Whether a file named as a HEIC is one inside: its first box is the `ftyp` every HEIC starts
 * with. A JPEG renamed to .heic isn't, and exiftool refuses to write to it.
 */
export const isHeic = (file: string): boolean => {
  const head = Buffer.alloc(8);
  const fd = openSync(file, "r");
  try {
    readSync(fd, head, 0, 8, 0);
  } finally {
    closeSync(fd);
  }
  return head.toString("latin1", 4, 8) === "ftyp";
};

/**
 * A file sharp can read: the picture itself, or a JPEG of a HEIC made by macOS's `sips`.
 *
 * @throws On another system, for a HEIC.
 */
export const readable = async (
  file: string,
  dir: string,
  platform = process.platform,
  signal?: AbortSignal,
): Promise<string> => {
  if (!needsSips(file)) return file;
  if (platform !== "darwin")
    throw new Error(
      `${file} is HEIC, which needs macOS's sips to convert: sync it on your Mac, or export a JPEG`,
    );
  /* v8 ignore start -- macOS only */
  const out = join(dir, "heic.jpg");
  await run("sips", ["-s", "format", "jpeg", file, "--out", out], { signal });
  return out;
  /* v8 ignore stop */
};

/** The camera, lens and exposure tags copied from the picture into its web copies. */
const CAMERA_TAGS = [
  "-IFD0:Make",
  "-IFD0:Model",
  "-ExifIFD:LensMake",
  "-ExifIFD:LensModel",
  "-ExifIFD:FocalLength",
  "-ExifIFD:FNumber",
  "-ExifIFD:ExposureTime",
  "-ExifIFD:ISO",
];

/** What a copy says beyond its file's facts, as its record has it. */
export interface Published {
  /** Where its license is set out, a web address. */
  readonly license?: string | undefined;
  /** Its tags by group, each a path as it leaves the files. */
  readonly tags?: Tags | undefined;
  /** The software it was edited in, as the site names it. */
  readonly software?: string | undefined;
  /** Its license's short terms, in words; written with the file marked as copyrighted. */
  readonly usage?: string | undefined;
}

/** Each tag group's top keyword, as Lightroom's tree has it. */
const GROUP_KEYWORDS = { who: "Who", what: "What", scene: "Scene" } as const;

/**
 * The exiftool arguments for the tags: each path under its group's keyword, as Lightroom reads
 * them back; each name once as a plain keyword; and the people named (pets aside).
 */
export const tagArgs = (tags: Tags | undefined): string[] => {
  const paths = TAG_GROUPS.flatMap((g) => (tags?.[g] ?? []).map((path) => ({ g, path })));
  const names = [...new Set(paths.map((t) => tagLeaf(t.path)))];
  const people = [
    ...new Set(paths.filter((t) => t.g === "who" && !isPet(t.path)).map((t) => tagLeaf(t.path))),
  ];
  return [
    ...paths.map((t) => `-XMP-lr:HierarchicalSubject=${GROUP_KEYWORDS[t.g]}|${t.path}`),
    ...names.map((n) => `-XMP-dc:Subject=${n}`),
    ...people.map((n) => `-XMP-iptcExt:PersonInImage=${n}`),
  ];
};

/**
 * Every tag {@link sharedArgs} may write. The one list: a restamp clears each before writing the
 * facts again, and a client's file may keep each, so a fact taken away leaves every copy.
 */
export const SHARED_TAGS = [
  "XMP-iptcCore:Location",
  "XMP-photoshop:City",
  "XMP-photoshop:State",
  "XMP-photoshop:Country",
  "XMP-iptcCore:CountryCode",
  "XMP-dc:Title",
  "XMP-photoshop:Headline",
  "XMP-dc:Description",
  "XMP-iptcCore:AltTextAccessibility",
  "XMP-dc:Creator",
  "XMP-photoshop:Credit",
  "XMP-dc:Rights",
  "XMP-xmpRights:WebStatement",
  "XMP-xmpRights:UsageTerms",
  "XMP-xmpRights:Marked",
  "XMP-xmp:CreatorTool",
  "XMP-lr:HierarchicalSubject",
  "XMP-dc:Subject",
  "XMP-iptcExt:PersonInImage",
] as const;

/**
 * The exiftool arguments, in XMP, that a picture's and a film's copies share: the place, the
 * words, who made it and its rights, the tags and the software.
 */
export const sharedArgs = (facts: Facts, more: Published = {}): string[] => {
  const args: string[] = [];
  const put = (tag: string, value: string | undefined): void => {
    if (value !== undefined) args.push(`-${tag}=${value}`);
  };
  put("XMP-iptcCore:Location", facts.location);
  put("XMP-photoshop:City", facts.town);
  put("XMP-photoshop:State", facts.state);
  put("XMP-photoshop:Country", facts.country);
  put("XMP-iptcCore:CountryCode", facts.countryCode);
  put("XMP-dc:Title", facts.title);
  put("XMP-photoshop:Headline", facts.headline);
  put("XMP-dc:Description", facts.caption);
  put("XMP-iptcCore:AltTextAccessibility", facts.alt);
  put("XMP-dc:Creator", facts.creator);
  put("XMP-photoshop:Credit", facts.credit);
  put("XMP-dc:Rights", facts.copyright);
  put("XMP-xmpRights:WebStatement", more.license);
  put("XMP-xmpRights:UsageTerms", more.usage);
  if (more.usage !== undefined) put("XMP-xmpRights:Marked", "True");
  put("XMP-xmp:CreatorTool", more.software);
  return [...args, ...tagArgs(more.tags)];
};

/**
 * The exiftool arguments that write what a picture's web copy may say: the camera's tags copied
 * from the picture, the time from its facts, and {@link sharedArgs}, with the EXIF the site's
 * readers look for first. Nothing else is written.
 */
export const publishedArgs = (source: string, facts: Facts, more: Published = {}): string[] => {
  const args = ["-tagsFromFile", source, ...CAMERA_TAGS];
  const put = (tag: string, value: string | undefined): void => {
    if (value !== undefined) args.push(`-${tag}=${value}`);
  };
  if (facts.taken) {
    put("ExifIFD:DateTimeOriginal", exifDate(facts.taken));
    put("ExifIFD:SubSecTimeOriginal", hundredthsOf(facts.taken));
    put("ExifIFD:OffsetTimeOriginal", facts.zone);
  }
  put("IFD0:Artist", facts.creator);
  put("IFD0:Copyright", facts.copyright);
  put("IFD0:Software", more.software);
  return [...args, ...sharedArgs(facts, more)];
};

/**
 * Writes metadata into copies, which start with none.
 *
 * @param what The file the copies are of, for the error.
 * @throws When exiftool can't write them.
 */
export const writeCopies = async (
  tool: ExifTool,
  what: string,
  args: readonly string[],
  files: readonly string[],
): Promise<void> => {
  // -m: a fresh copy has no EXIF yet, which exiftool would otherwise warn about.
  const { err } = await tool.run(["-q", "-m", "-overwrite_original", ...args, ...files]);
  if (/^Error/m.test(err))
    throw new Error(`exiftool could not write ${what}'s copies: ${err.trim()}`);
};

/** One width's copy, in the scratch folder. */
export interface Copy {
  readonly width: number;
  readonly file: string;
}

/** A picture's web copies, made in a scratch folder. */
export interface Copies {
  readonly width: number;
  readonly height: number;
  /** Each width's WebP. */
  readonly files: readonly Copy[];
  /** Each width's HDR JPEG, for a picture exported with HDR. */
  readonly hdr?: readonly Copy[] | undefined;
  readonly preview: string;
}

/**
 * Makes a picture's WebP copies at the site's widths and its preview, with no metadata in them;
 * and, when asked, an HDR JPEG of each width that keeps the picture's gain map.
 *
 * @param input A picture sharp can read.
 * @param dir The scratch folder the copies go in.
 * @param how Make the HDR copies too, and turn the copies into Display P3.
 */
export const webCopies = async (input: string, dir: string, how: How = {}): Promise<Copies> => {
  const { width, height } = await sizeOf(input);
  const widths = widthsFor(width);
  const space: Space = how.wide ? "wide" : "srgb";
  const files = await Promise.all(
    widths.map(async (w) => {
      const out = join(dir, `${w}.webp`);
      // sharp writes no metadata unless asked; the color profile is kept so colors stay true, or
      // turned into Display P3 when it is wider.
      await siteColor(sharp(input).autoOrient().resize({ width: w }), space)
        .webp({ quality: QUALITY })
        .toFile(out);
      return { width: w, file: out };
    }),
  );
  const made: Copies = { width, height, files, preview: await makePreview(input) };
  return how.hdr ? { ...made, hdr: await hdrCopies(input, dir, widths, space) } : made;
};

/**
 * Makes an HDR picture's gain-map JPEGs at the given widths. Like the WebP, each starts with no
 * metadata beyond the color profile and the gain map.
 *
 * @throws When the picture has no gain map to keep.
 */
export const hdrCopies = async (
  input: string,
  dir: string,
  widths: readonly number[],
  space: Space = "srgb",
): Promise<Copy[]> =>
  Promise.all(
    widths.map(async (w) => {
      const out = join(dir, `${w}-hdr.jpg`);
      await siteColor(sharp(input).autoOrient().resize({ width: w }), space)
        .keepGainMap()
        .jpeg({ quality: HDR_QUALITY })
        .toFile(out);
      if ((await sharp(out).metadata()).gainMap === undefined)
        throw new Error(`the HDR copy of ${input} at ${w} lost its gain map`);
      return { width: w, file: out };
    }),
  );

/**
 * Makes a picture's web copies and its preview, with only the published facts in them.
 *
 * @param tool The run's exiftool.
 * @param file The picture.
 * @param facts Its facts, as the record will have them.
 * @param dir A scratch folder the copies go in, which the caller deletes once they are sent.
 * @param more What else the record says of it: its license, tags and software.
 * @param how Make HDR copies too, and turn the copies into Display P3.
 */
export const makeCopies = async (
  tool: ExifTool,
  file: string,
  facts: Facts,
  dir: string,
  more: Published = {},
  how: How = {},
): Promise<Copies> => {
  const input = await readable(file, dir, process.platform, how.signal);
  const copies = await webCopies(input, dir, how);
  await writeCopies(
    tool,
    file,
    publishedArgs(input, facts, more),
    [...copies.files, ...(copies.hdr ?? [])].map((f) => f.file),
  );
  for (const c of copies.hdr ?? [])
    // oxlint-disable-next-line no-await-in-loop -- a few small reads, in turn
    if ((await sharp(c.file).metadata()).gainMap === undefined)
      throw new Error(`exiftool dropped the gain map from ${file}'s HDR copy at ${c.width}`);
  return copies;
};
