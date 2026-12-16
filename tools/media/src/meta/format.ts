// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Format fixes, in fields only (never pixels or file names), and the files sync can't take.
 *
 * @module
 */

import { extname } from "node:path";
import type { FileInfo } from "./facts.ts";

/** The extensions that are one type, as exiftool names them. */
const SAME: Readonly<Record<string, string>> = {
  jpeg: "jpg",
  tiff: "tif",
  heif: "heic",
  crx: "cr3",
  m4v: "mp4",
};

const norm = (ext: string): string => SAME[ext.toLowerCase()] ?? ext.toLowerCase();

/** A field fix: what it changes, and the assignment that does it. */
export interface FormatFix {
  readonly field: string;
  readonly from: string;
  readonly to: string;
  readonly arg: string;
}

/** The field fixes a file needs. */
export const formatFixes = (info: FileInfo, owner: string): FormatFix[] => {
  const fixes: FormatFix[] = [];
  const o = info.orientation;
  if (o !== undefined && !(Number.isInteger(o) && o >= 1 && o <= 8))
    fixes.push({ field: "orientation", from: String(o), to: "1", arg: "-IFD0:Orientation#=1" });
  if (info.profile?.toLowerCase().includes("srgb") && info.colorSpace !== 1)
    fixes.push({
      field: "color space",
      from: info.colorSpace === undefined ? "" : String(info.colorSpace),
      to: "sRGB",
      arg: "-ExifIFD:ColorSpace#=1",
    });
  if (info.kind === "pdf" && !info.author)
    fixes.push({ field: "author", from: "", to: owner, arg: `-PDF:Author=${owner}` });
  return fixes;
};

/** Why sync can't take a file as it is, if it can't. */
export const formatProblem = (info: FileInfo, exported: boolean): string | undefined => {
  const ext = norm(extname(info.file).slice(1));
  if (info.typeExt && norm(info.typeExt) !== ext)
    return `is really ${info.type ?? info.typeExt}: rename it to .${info.typeExt.toLowerCase()}`;
  if (info.kind === "raw" && !exported)
    return "is a RAW file with no export: export it from Lightroom (sync never uploads RAW)";
  return undefined;
};
