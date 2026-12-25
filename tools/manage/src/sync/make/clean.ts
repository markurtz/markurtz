// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a client gallery's files say about their picture: what the site shows of a picture as its
 * tags (its town, state and country, camera, lens and settings, time, words, rights and public
 * tags) and nothing else. So no GPS, no camera or lens serial number, no maker notes and no edit
 * history leave the Mac, in a download, an original, a print file or a film.
 *
 * A download is made new, so it starts with none of its export's metadata and gets only these
 * facts. An original and a print file go up with their pixels untouched: a copy has its
 * metadata cleared and these facts written back, keeping its color profile, its orientation and
 * an HDR picture's gain map. A film goes into a new container with its streams copied as they
 * are, so its location track and maker data stay behind. A JPEG keeps only its pictures, so a
 * motion photo's film goes; a TIFF's main folder, which can't be cleared whole, is cleared tag by
 * tag. Last, every file is read once more, every part of it, and one that still says where it
 * was taken, a serial or an owner is refused.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { publicPaths } from "@markurtz/media-contract/tags";
import { ORIGINS } from "../../shared/client.ts";
import type { ExifTool } from "../../shared/exiftool.ts";
import type { Upload } from "../record.ts";
import { hasGainMap, publishedArgs, sizeOf, writeCopies } from "./image.ts";
import { filmArgs } from "./video.ts";

const run = promisify(execFile);

/** Whether a picture opens, read through to its last pixel, small so a big one isn't held whole. */
const opens = async (file: string): Promise<boolean> => {
  try {
    await sharp(file).resize(64, 64, { fit: "inside" }).raw().toBuffer();
    return true;
  } catch {
    return false;
  }
};

/**
 * Whether a cleaned copy is still its file's picture: the same size, and it opens whenever its
 * file does. A cleared tag the picture needs shows here.
 */
const samePicture = async (file: string, out: string): Promise<boolean> => {
  const [before, after] = await Promise.all(
    [file, out].map((f) => sizeOf(f).catch(() => undefined)),
  );
  if (before?.width !== after?.width || before?.height !== after?.height) return false;
  return (await opens(out)) || !(await opens(file));
};

/** Whether a file is a JPEG, by its name. */
const isJpeg = (file: string): boolean => /^\.jpe?g$/i.test(extname(file));

/** The upload a gallery file is made from: its file, its facts and its camera. */
export type Source = Pick<Upload, "file" | "kind" | "facts" | "info">;

/** Where a client's photos' terms are set out: always the live site, as the files outlive a run. */
export const CLIENT_TERMS = `${ORIGINS.production}/studio/clients/terms/`;

/** A client's photos' license, in a line, as each file carries it. */
export const CLIENT_USAGE =
  "Personal use only: keep, print and share with credit. No commercial use. Terms: markurtz.com/studio/clients/terms";

/**
 * The exiftool arguments that write a gallery file's facts: a picture's as its site copies have
 * them, a film's in XMP, with the personal-use terms. Only public tags go, as the gallery shows them.
 */
export const factArgs = (u: Source): string[] => {
  const more = {
    license: CLIENT_TERMS,
    usage: CLIENT_USAGE,
    tags: {
      who: publicPaths(u.facts.who),
      what: publicPaths(u.facts.what),
      scene: publicPaths(u.facts.scene),
    },
  };
  return u.kind === "video"
    ? filmArgs(u.info, u.facts, more)
    : publishedArgs(u.file, u.facts, more);
};

/**
 * The main-folder tags a TIFF's pixels need: its size, layout, compression and resolution, and
 * which way up it is. Clearing all leaves a TIFF's main folder, so every other tag in it is
 * cleared by name.
 */
export const MAIN_FOLDER_KEEP = new Set([
  "SubfileType",
  "OldSubfileType",
  "ImageWidth",
  "ImageHeight",
  "BitsPerSample",
  "Compression",
  "PhotometricInterpretation",
  "FillOrder",
  "StripOffsets",
  "Orientation",
  "SamplesPerPixel",
  "RowsPerStrip",
  "StripByteCounts",
  "XResolution",
  "YResolution",
  "PlanarConfiguration",
  "ResolutionUnit",
  "Predictor",
  "ColorMap",
  "TileWidth",
  "TileLength",
  "TileOffsets",
  "TileByteCounts",
  "ExtraSamples",
  "SampleFormat",
  "JPEGTables",
  "YCbCrCoefficients",
  "YCbCrSubSampling",
  "YCbCrPositioning",
  "ReferenceBlackWhite",
  // What exiftool names a JPEG-compressed TIFF's strips, and a raw file's JPEG.
  "PreviewImage",
  "PreviewImageStart",
  "PreviewImageLength",
  "JpgFromRaw",
  "JpgFromRawStart",
  "JpgFromRawLength",
  "OtherImage",
  "OtherImageStart",
  "OtherImageLength",
  "ThumbnailImage",
  "ThumbnailOffset",
  "ThumbnailLength",
]);

/** The exiftool arguments that clear a TIFF's main-folder (and other pages') tags its pixels don't need. */
export const mainFolderArgs = async (tool: ExifTool, file: string): Promise<string[]> => {
  const [row = {}] = await tool.json<Record<string, unknown>>([
    "-a",
    "-G1",
    "-s",
    "-EXIF:all",
    file,
  ]);
  return Object.keys(row)
    .filter((k) => {
      const [group = "", name = ""] = k.split(":");
      return (group === "IFD0" || OTHER_PAGES.test(group)) && !MAIN_FOLDER_KEEP.has(name);
    })
    .map((k) => `-${k}=`);
};

/**
 * Where a JPEG's pictures end: its own, then each it holds right after it (an HDR photo's gain
 * map), from its start marker to its end marker. What follows, such as a motion photo's film, is
 * not a picture. A file that doesn't start as a JPEG ends where it ends.
 */
export const picturesEnd = (data: Uint8Array): number => {
  let at = 0;
  for (;;) {
    const end = data[at] === 0xff && data[at + 1] === 0xd8 ? jpegEnd(data, at) : undefined;
    if (end === undefined) return at === 0 ? data.length : at;
    at = end;
  }
};

/** Where one JPEG ends, just past its end marker; undefined when it doesn't. */
const jpegEnd = (data: Uint8Array, start: number): number | undefined => {
  let i = start + 2;
  while (i + 1 < data.length) {
    if (data[i] !== 0xff) return undefined;
    const marker = data[i + 1] as number;
    if (marker === 0xd9) return i + 2;
    if (marker === 0xff) {
      // A fill byte before a marker.
      i += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    i += 2 + (((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0));
    if (marker !== 0xda) continue;
    // After a scan's header comes its coded data, where a 0xff is followed by 0 or a restart.
    while (i + 1 < data.length) {
      const next = data[i + 1] as number;
      if (data[i] === 0xff && next !== 0 && (next < 0xd0 || next > 0xd7)) break;
      i += 1;
    }
  }
  return undefined;
};

/** A file this Sync won't send to a client: it can't be made clean. */
export class Refused extends Error {}

/**
 * What the site shows of a picture, by exiftool's group and tag: the only facts a file a client
 * gets may keep. The camera, lens and exposure, the time and its zone, the town, state and
 * country, the words, who made it, the credit, rights and license, the software, and the tags.
 */
export const SHOWN = new Set([
  "IFD0:Make",
  "IFD0:Model",
  "IFD0:Artist",
  "IFD0:Copyright",
  "IFD0:Software",
  "ExifIFD:LensMake",
  "ExifIFD:LensModel",
  "ExifIFD:FocalLength",
  "ExifIFD:FNumber",
  "ExifIFD:ExposureTime",
  "ExifIFD:ISO",
  "ExifIFD:DateTimeOriginal",
  "ExifIFD:SubSecTimeOriginal",
  "ExifIFD:OffsetTimeOriginal",
  "XMP-tiff:Make",
  "XMP-tiff:Model",
  "XMP-exifEX:LensModel",
  "XMP-exif:DateTimeOriginal",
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
]);

/**
 * The groups that only describe a file's pixels, kept whole: its color profile, an HDR photo's
 * gain map and its index, a film's tracks, and each format's own layout.
 */
const LAYOUT_GROUPS =
  /^(JFIF|Adobe|APP2|ICC_Profile\d*|ICC-\w+?\d*|MPF\d+|MPImage\d+|RIFF|QuickTime|Track\d+|XMP-x|XMP-hdrgm|XMP-GContainer|XMP-Item)$/;

/** The layout tags, in the groups that also hold facts. */
const LAYOUT = new Set([
  ...[...MAIN_FOLDER_KEEP].map((t) => `IFD0:${t}`),
  "ExifIFD:ExifVersion",
  "ExifIFD:FlashpixVersion",
  "ExifIFD:ColorSpace",
  "ExifIFD:ComponentsConfiguration",
  "ExifIFD:ExifImageWidth",
  "ExifIFD:ExifImageHeight",
  ...[
    "ImageWidth",
    "ImageHeight",
    "BitDepth",
    "ColorType",
    "Compression",
    "Filter",
    "Interlace",
    "Gamma",
    "SRGBRendering",
    "PixelsPerUnitX",
    "PixelsPerUnitY",
    "PixelUnits",
    "SignificantBits",
  ].map((t) => `PNG:${t}`),
]);

/** Names that say where a file was taken, or whose camera or computer: never kept. */
const NEVER = /GPS|Serial|Owner|HostComputer|Location/i;

/** A TIFF's other pages (a pyramid's smaller sizes, a thumbnail page), laid out as its first. */
const OTHER_PAGES = /^(IFD[1-9]\d*|SubIFD\d*)$/;

/** exiftool's own groups: what it says of the file, not what the file says. */
const OWN = /^(SourceFile|System|File|ExifTool|Composite)(:|$)/;

/** Whether a file a client gets may hold this tag (exiftool's `group:tag`). */
export const kept = (tag: string): boolean => {
  if (OWN.test(tag) || SHOWN.has(tag)) return true;
  const [group = "", name = ""] = tag.split(":");
  // A layout group is trusted for its layout, never for a place, a serial or an owner.
  if (NEVER.test(name)) return false;
  return (
    LAYOUT.has(tag) ||
    LAYOUT_GROUPS.test(group) ||
    (OTHER_PAGES.test(group) && MAIN_FOLDER_KEEP.has(name))
  );
};

/**
 * Checks a file about to go to a client, every part of it (a held picture, a film's own tracks):
 * it may hold only what the site shows and what its pixels need. Anything else stops it.
 *
 * @param what The file it was made from, for the error.
 * @throws Refused, naming what it still holds.
 */
export const checkClean = async (tool: ExifTool, what: string, file: string): Promise<void> => {
  const [row = {}] = await tool.json<Record<string, unknown>>(["-a", "-G1", "-s", "-ee3", file]);
  const left = [...new Set(Object.keys(row).filter((k) => !kept(k)))];
  if (left.length)
    throw new Refused(
      `${what}: its copy for the client still says ${left.join(", ")}, so this Sync stops before sending it; export it again without them, or take it out of the folder`,
    );
};

/**
 * The exiftool arguments that clear what else a JPEG holds, in groups the clear list doesn't
 * name (a camera's or an app's own segment): every group of it that isn't its layout.
 */
export const otherGroupArgs = async (tool: ExifTool, file: string): Promise<string[]> => {
  const [row = {}] = await tool.json<Record<string, unknown>>(["-a", "-G1", "-s", file]);
  const groups = new Set(Object.keys(row).map((k) => k.split(":")[0] ?? ""));
  return [...groups]
    .filter((g) => g && !OWN.test(`${g}:`) && !LAYOUT_GROUPS.test(g))
    .map((g) => `-${g}:all=`);
};

/**
 * The exiftool arguments that clear a picture file's metadata but what its pixels need: its
 * color profile, its orientation, and an HDR JPEG's gain map (its MPF index, its ISO 21496-1
 * segment and its XMP description). A JPEG's are cleared group by group, as clearing all would
 * take the gain map's segments too.
 */
export const clearArgs = (file: string): string[] =>
  isJpeg(file)
    ? [
        "-EXIF:all=",
        "-XMP:all=",
        "-IPTC:all=",
        "-Photoshop:all=",
        "-MakerNotes:all=",
        "-JUMBF:all=",
        "-FlashPix:all=",
        "-Comment=",
        "-tagsFromFile",
        "@",
        "-IFD0:Orientation",
        "-XMP-hdrgm:all",
        "-XMP-GContainer:all",
      ]
    : ["-all=", "--ICC_Profile:all", "-tagsFromFile", "@", "-IFD0:Orientation"];

/**
 * Copies a picture file, its export or its print file, with only its export's facts in it. A
 * JPEG keeps its pictures (and an HDR photo's gain map) and loses what follows them, such as a
 * motion photo's film; a TIFF's main folder is cleared by name.
 *
 * @param file The file to copy: the export's own, or its print file.
 * @throws When an HDR photo's gain map didn't survive, or the copy still says what it mustn't.
 */
export const cleanPicture = async (
  tool: ExifTool,
  u: Source,
  file: string,
  out: string,
): Promise<void> => {
  const jpeg = isJpeg(file);
  // Read and copied off the server's own thread: a print file can be hundreds of megabytes.
  if (jpeg) {
    const data = await readFile(file);
    await writeFile(out, data.subarray(0, picturesEnd(data)));
  } else await copyFile(file, out);
  // A JPEG's other groups go before what it keeps is put back; a TIFF's main folder, after
  // clearing all, which leaves it.
  const clear = jpeg
    ? [...(await otherGroupArgs(tool, file)), ...clearArgs(file)]
    : [...clearArgs(file), ...(await mainFolderArgs(tool, file))];
  await writeCopies(tool, file, [...clear, ...factArgs(u)], [out]);
  if ((await hasGainMap(file)) && !(await hasGainMap(out)))
    throw new Refused(
      `${file}: its gain map didn't survive clearing its metadata, so this Sync stops before sending it; export it again`,
    );
  if (!(await samePicture(file, out)))
    throw new Refused(
      `${file}: its copy for the client no longer opens as the same picture, so this Sync stops before sending it; export it again as a JPEG, or a TIFF with ZIP or no compression`,
    );
  await checkClean(tool, file, out);
};

/** The ffmpeg arguments that put a film's streams, as they are, in a container with no metadata. */
export const remuxArgs = (input: string, output: string): string[] => [
  "-v",
  "error",
  "-y",
  "-i",
  input,
  "-map",
  "0:v:0",
  "-map",
  "0:a?",
  "-c",
  "copy",
  "-map_metadata",
  "-1",
  "-map_metadata:s:v",
  "-1",
  "-map_metadata:s:a",
  "-1",
  "-map_chapters",
  "-1",
  "-movflags",
  "+faststart",
  "-fflags",
  "+bitexact",
  output,
];

/** Copies a film, its streams untouched, with only its facts in it; `signal` stops it mid-copy. */
export const cleanFilm = async (
  tool: ExifTool,
  u: Source,
  out: string,
  signal?: AbortSignal,
): Promise<void> => {
  await run(process.env["MEDIA_FFMPEG"] ?? "ffmpeg", remuxArgs(u.file, out), {
    maxBuffer: 1 << 24,
    signal,
  });
  await writeCopies(tool, u.file, factArgs(u), [out]);
  await checkClean(tool, u.file, out);
};

/** Copies a gallery entry's file, picture or film, with only its facts in it. */
export const cleanOriginal = (
  tool: ExifTool,
  u: Source,
  out: string,
  signal?: AbortSignal,
): Promise<void> =>
  u.kind === "video" ? cleanFilm(tool, u, out, signal) : cleanPicture(tool, u, u.file, out);
