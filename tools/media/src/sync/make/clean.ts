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
 * are, so its location track and maker data stay behind.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { copyFileSync } from "node:fs";
import { extname } from "node:path";
import { promisify } from "node:util";
import { publicPaths } from "@markurtz/media-contract/tags";
import type { ExifTool } from "../../shared/exiftool.ts";
import type { Upload } from "../record.ts";
import { publishedArgs, writeCopies } from "./image.ts";
import { filmArgs } from "./video.ts";

const run = promisify(execFile);

/** The upload a gallery file is made from: its file, its facts and its camera. */
export type Source = Pick<Upload, "file" | "kind" | "facts" | "info">;

/**
 * The exiftool arguments that write a gallery file's facts: a picture's as its site copies have
 * them, a film's in XMP. Only public tags go, as the gallery shows them.
 */
export const factArgs = (u: Source): string[] => {
  const more = {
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
 * The main folder's tags that say something of a TIFF beyond its pixels, which clearing all leaves
 * in a TIFF: the facts written after put back those the site shows.
 */
export const MAIN_FOLDER_TEXT = [
  "ImageDescription",
  "DocumentName",
  "PageName",
  "Make",
  "Model",
  "Software",
  "ModifyDate",
  "Artist",
  "HostComputer",
  "TargetPrinter",
  "Copyright",
  "Rating",
  "RatingPercent",
  "XPTitle",
  "XPComment",
  "XPAuthor",
  "XPKeywords",
  "XPSubject",
];

/**
 * The exiftool arguments that clear a picture file's metadata but what its pixels need: its
 * color profile, its orientation, and an HDR JPEG's gain map (its MPF index, its ISO 21496-1
 * segment and its XMP description). A JPEG's are cleared group by group, as clearing all would
 * take the gain map's segments too.
 */
export const clearArgs = (file: string): string[] =>
  /^\.jpe?g$/i.test(extname(file))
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
    : [
        "-all=",
        "--ICC_Profile:all",
        // A TIFF's main folder can't be cleared whole, so its text fields go by name.
        ...MAIN_FOLDER_TEXT.map((t) => `-IFD0:${t}=`),
        "-tagsFromFile",
        "@",
        "-IFD0:Orientation",
      ];

/**
 * Copies a picture file, its export or its print file, with only its export's facts in it.
 *
 * @param file The file to copy: the export's own, or its print file.
 */
export const cleanPicture = async (
  tool: ExifTool,
  u: Source,
  file: string,
  out: string,
): Promise<void> => {
  copyFileSync(file, out);
  await writeCopies(tool, file, [...clearArgs(file), ...factArgs(u)], [out]);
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

/** Copies a film, its streams untouched, with only its facts in it. */
export const cleanFilm = async (tool: ExifTool, u: Source, out: string): Promise<void> => {
  await run(process.env["MEDIA_FFMPEG"] ?? "ffmpeg", remuxArgs(u.file, out), {
    maxBuffer: 1 << 24,
  });
  await writeCopies(tool, u.file, factArgs(u), [out]);
};

/** Copies a gallery entry's file, picture or film, with only its facts in it. */
export const cleanOriginal = (tool: ExifTool, u: Source, out: string): Promise<void> =>
  u.kind === "video" ? cleanFilm(tool, u, out) : cleanPicture(tool, u, u.file, out);
