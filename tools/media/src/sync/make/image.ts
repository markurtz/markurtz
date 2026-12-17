// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A picture's web copies: WebP at the site's widths (never wider than the picture) and a blurred
 * preview. Every copy starts with no metadata at all; only what may be published is written back:
 * the camera, lens and exposure, the time and its zone, the town, state and country, and the
 * title, caption and alt text. So GPS, serial numbers, the owner's name, editing history, face
 * regions and street lines never leave the Mac.
 *
 * HEIC is turned into a JPEG with macOS's `sips` first; sharp can't read it.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { extname, join } from "node:path";
import sharp from "sharp";
import { PREVIEW_MAX_BYTES } from "@markurtz/media-contract/files";
import type { Facts } from "../../meta/facts.ts";
import { exifDate, hundredthsOf } from "../../meta/times.ts";
import type { ExifTool } from "../../shared/exiftool.ts";

/** The widths the site asks for. */
export const WIDTHS = [480, 960, 1600, 2400] as const;

/** The WebP quality of every web copy. */
export const QUALITY = 82;

/**
 * How web copies are made. A new way gives every picture a new version, so a rerun remakes
 * them under new addresses and the year-long cache stays right.
 */
export const MADE = `webp-q${QUALITY}-published-facts-only`;

/** How many hex characters a version takes. */
const VERSION_LENGTH = 8;

/** A picture's version: from its fingerprint and the way its copies are made. */
export const versionFor = (fingerprint: string, made = MADE): string =>
  createHash("sha256").update(`${fingerprint}\n${made}`).digest("hex").slice(0, VERSION_LENGTH);

/** The widths a picture gets: the site's, never wider than the picture itself. */
export const widthsFor = (width: number): number[] => {
  const fit = WIDTHS.filter((w) => w <= width);
  return fit.length ? fit : [width];
};

/** How wide a blurred preview is, in pixels. */
export const PREVIEW_WIDTH = 16;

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

/** Whether a picture needs turning into a JPEG before sharp reads it. */
export const needsSips = (file: string): boolean => /^\.hei[cf]$/i.test(extname(file));

/**
 * A file sharp can read: the picture itself, or a JPEG of a HEIC made by macOS's `sips`.
 *
 * @throws On another system, for a HEIC.
 */
export const readable = (file: string, dir: string, platform = process.platform): string => {
  if (!needsSips(file)) return file;
  if (platform !== "darwin")
    throw new Error(
      `${file} is HEIC, which needs macOS's sips to convert: sync it on your Mac, or export a JPEG`,
    );
  /* v8 ignore start -- macOS only */
  const out = join(dir, "heic.jpg");
  execFileSync("sips", ["-s", "format", "jpeg", file, "--out", out], { stdio: "ignore" });
  return out;
  /* v8 ignore stop */
};

/** The camera, lens and exposure tags copied from the picture into its web copies. */
const CAMERA_TAGS = [
  "-IFD0:Make",
  "-IFD0:Model",
  "-ExifIFD:LensModel",
  "-ExifIFD:FocalLength",
  "-ExifIFD:FNumber",
  "-ExifIFD:ExposureTime",
  "-ExifIFD:ISO",
];

/**
 * The exiftool arguments that write what a web copy may say: the camera's tags copied from the
 * picture, the time, place and words from its facts, and who made it, its copyright and its
 * license. Nothing else is written.
 *
 * @param license Where its license is set out, a web address.
 */
export const publishedArgs = (source: string, facts: Facts, license?: string): string[] => {
  const args = ["-tagsFromFile", source, ...CAMERA_TAGS];
  const put = (tag: string, value: string | undefined): void => {
    if (value !== undefined) args.push(`-${tag}=${value}`);
  };
  if (facts.taken) {
    put("ExifIFD:DateTimeOriginal", exifDate(facts.taken));
    put("ExifIFD:SubSecTimeOriginal", hundredthsOf(facts.taken));
    put("ExifIFD:OffsetTimeOriginal", facts.zone);
  }
  put("XMP-photoshop:City", facts.town);
  put("XMP-photoshop:State", facts.state);
  put("XMP-photoshop:Country", facts.country);
  put("XMP-iptcCore:CountryCode", facts.countryCode);
  put("XMP-dc:Title", facts.title);
  put("XMP-photoshop:Headline", facts.headline);
  put("XMP-dc:Description", facts.caption);
  put("XMP-iptcCore:AltTextAccessibility", facts.alt);
  put("XMP-dc:Creator", facts.creator);
  put("IFD0:Artist", facts.creator);
  put("XMP-photoshop:Credit", facts.credit);
  put("XMP-dc:Rights", facts.copyright);
  put("IFD0:Copyright", facts.copyright);
  put("XMP-xmpRights:WebStatement", license);
  return args;
};

/** A picture's web copies, made in a scratch folder. */
export interface Copies {
  readonly width: number;
  readonly height: number;
  /** Each width's file. */
  readonly files: readonly { readonly width: number; readonly file: string }[];
  readonly preview: string;
}

/**
 * Makes a picture's WebP copies at the site's widths and its preview, with no metadata in them.
 *
 * @param input A picture sharp can read.
 * @param dir The scratch folder the copies go in.
 */
export const webCopies = async (input: string, dir: string): Promise<Copies> => {
  const { width, height } = await sizeOf(input);
  const files = await Promise.all(
    widthsFor(width).map(async (w) => {
      const out = join(dir, `${w}.webp`);
      // sharp writes no metadata unless asked; the color profile is kept so colors stay true.
      await sharp(input)
        .autoOrient()
        .resize({ width: w })
        .keepIccProfile()
        .webp({ quality: QUALITY })
        .toFile(out);
      return { width: w, file: out };
    }),
  );
  return { width, height, files, preview: await makePreview(input) };
};

/**
 * Makes a picture's web copies and its preview, with only the published facts in them.
 *
 * @param tool The run's exiftool.
 * @param file The picture.
 * @param facts Its facts, as the record will have them.
 * @param dir A scratch folder the copies go in, which the caller deletes once they are sent.
 * @param license Where its license is set out, a web address.
 */
export const makeCopies = async (
  tool: ExifTool,
  file: string,
  facts: Facts,
  dir: string,
  license?: string,
): Promise<Copies> => {
  const input = readable(file, dir);
  const copies = await webCopies(input, dir);
  // -m: sharp's WebP has no EXIF yet, which exiftool would otherwise warn about.
  const { err } = await tool.run([
    "-q",
    "-m",
    "-overwrite_original",
    ...publishedArgs(input, facts, license),
    ...copies.files.map((f) => f.file),
  ]);
  if (/^Error/m.test(err))
    throw new Error(`exiftool could not write ${file}'s copies: ${err.trim()}`);
  return copies;
};
