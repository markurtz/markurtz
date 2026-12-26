// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The files a job is given: folders are walked (hidden files and folders left out), and
 * each file gets its kind from its extension.
 *
 * @module
 */

import { readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";

/**
 * What a file is to the toolkit. A `source` is a camera's own file that only its maker's app
 * reads (an Insta360 film or photo, `.insv` or `.insp`, or a GoPro Max film, `.360`): it is never
 * sent as it is. Beside an export of the same name it goes with that export; alone it shows, as
 * needing one.
 */
export type Kind = "raw" | "image" | "video" | "pdf" | "sidecar" | "source" | "other";

const KINDS: Readonly<Record<string, Kind>> = {
  cr3: "raw",
  cr2: "raw",
  nef: "raw",
  arw: "raw",
  dng: "raw",
  raf: "raw",
  orf: "raw",
  rw2: "raw",
  jpg: "image",
  jpeg: "image",
  heic: "image",
  heif: "image",
  png: "image",
  tif: "image",
  tiff: "image",
  webp: "image",
  mp4: "video",
  mov: "video",
  m4v: "video",
  pdf: "pdf",
  xmp: "sidecar",
  // Camera Raw's own data beside a RAW (its AI masks and denoise), which only Lightroom reads.
  acr: "sidecar",
  // A 360 camera's own films and photos: Insta360's and GoPro Max's.
  insv: "source",
  insp: "source",
  "360": "source",
};

/**
 * Files no part of the toolkit reads, lists or sends: a 360 camera's low-resolution preview
 * (`.lrv`), which its app makes beside each film.
 */
const IGNORED: ReadonlySet<string> = new Set(["lrv"]);

/** Whether the toolkit leaves a file out everywhere. */
export const ignored = (file: string): boolean => IGNORED.has(extname(file).slice(1).toLowerCase());

/** Why a camera's own file isn't sent, as the app and sync say it. */
export const NEEDS_EXPORT = "needs an export (360 camera file)";

/** Why a RAW with no export isn't sent, as the app and sync say it. */
export const RAW_NEEDS_EXPORT = "needs an export from Lightroom (Sync never sends a RAW)";

/** A file's kind, from its extension. */
export const kindOf = (file: string): Kind =>
  KINDS[extname(file).slice(1).toLowerCase()] ?? "other";

/** Exports a source pairs with: a film's or a photo's, by its name. */
const EXPORTS: ReadonlySet<Kind> = new Set(["video", "image"]);

/**
 * The export of a camera's own file among some files: a film or picture in its folder with the
 * same name, its ending aside.
 */
export const exportOf = (source: string, files: readonly string[]): string | undefined => {
  const stem = join(dirname(source), stemOf(source)).toLowerCase();
  return files.find(
    (f) => EXPORTS.has(kindOf(f)) && join(dirname(f), stemOf(f)).toLowerCase() === stem,
  );
};

/** Whether a file is a TIFF, which beside an export of the same name is its print file. */
export const isTiff = (file: string): boolean => /^\.tiff?$/i.test(extname(file));

/**
 * Why a TIFF with no export of the same name beside it isn't sent: it is a print file, and the
 * site's copies come from the export.
 */
export const TIFF_NEEDS_EXPORT = "needs a JPEG export for the site";

/** A unit's print file: a TIFF that came with an export of the same name, not leading it. */
export const printOf = (files: readonly string[]): string | undefined =>
  files[0] !== undefined && !isTiff(files[0]) ? files.slice(1).find(isTiff) : undefined;

/** A file's name without its extension. */
export const stemOf = (file: string): string => basename(file, extname(file));

/** Whether meta reads and writes the facts of this kind. */
export const fixable = (kind: Kind): boolean =>
  kind !== "sidecar" && kind !== "source" && kind !== "other";

/** Every file under the given files and folders, absolute, sorted, once each; hidden files,
 * exiftool's backups (`<name>_original`) and {@link ignored} files left out. */
export const gather = (paths: readonly string[]): string[] => {
  const found = new Set<string>();
  // The folders being gone through, by where each really is: a link back up to one of them is
  // not followed, so a loop ends. A link to a folder elsewhere is read as its own folder.
  const within = new Set<string>();
  const walk = (path: string): void => {
    // A link to nothing is no file to read.
    const stat = statSync(path, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isDirectory()) {
      found.add(path);
      return;
    }
    const real = `${stat.dev}:${stat.ino}`;
    if (within.has(real)) return;
    within.add(real);
    for (const entry of readdirSync(path))
      if (!entry.startsWith(".") && !entry.endsWith("_original") && !ignored(entry))
        walk(join(path, entry));
    within.delete(real);
  };
  for (const p of paths) {
    // A path named itself must be there; a broken link met inside a folder is passed by.
    statSync(resolve(p));
    walk(resolve(p));
  }
  return [...found].toSorted();
};
