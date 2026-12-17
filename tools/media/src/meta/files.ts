// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The files a job is given: folders are walked (hidden files and folders left out), and
 * each file gets its kind from its extension.
 *
 * @module
 */

import { readdirSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";

/** What a file is to the toolkit. */
export type Kind = "raw" | "image" | "video" | "pdf" | "sidecar" | "other";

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
};

/** A file's kind, from its extension. */
export const kindOf = (file: string): Kind =>
  KINDS[extname(file).slice(1).toLowerCase()] ?? "other";

/** A file's name without its extension. */
export const stemOf = (file: string): string => basename(file, extname(file));

/** Whether meta reads and writes the facts of this kind. */
export const fixable = (kind: Kind): boolean => kind !== "sidecar" && kind !== "other";

/** Every file under the given files and folders, absolute, sorted, once each; hidden files and
 * exiftool's backups (`<name>_original`) left out. */
export const gather = (paths: readonly string[]): string[] => {
  const found = new Set<string>();
  const walk = (path: string): void => {
    if (!statSync(path).isDirectory()) {
      found.add(path);
      return;
    }
    for (const entry of readdirSync(path))
      if (!entry.startsWith(".") && !entry.endsWith("_original")) walk(join(path, entry));
  };
  for (const p of paths) walk(resolve(p));
  return [...found].toSorted();
};
