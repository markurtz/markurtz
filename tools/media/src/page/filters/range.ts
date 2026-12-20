// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A photo's file, as facts rather than states: its dynamic range (HDR, a JPEG exported with a gain
 * map, which the site shows in HDR; SDR; or HDR not kept, an HDR file of another type that goes
 * to the site as SDR), its color (its profile and bits), and its print file, a 16-bit TIFF beside
 * it that client galleries offer as a download. A photo with local files takes its leader's; a
 * photo only on the site takes what was sent. Each fact is shown, filtered on and noted here.
 *
 * @module
 */

import type { Picture } from "../api.ts";
import { typeOf } from "./attention.ts";
import type { Words } from "./states.ts";

/** A photo's dynamic range. */
export type Range = "hdr" | "sdr" | "lost";

/** The dynamic ranges, in order. */
export const RANGES: readonly Words<Range>[] = [
  { value: "hdr", name: "HDR", help: "Exported with HDR: HDR screens show it in HDR on the site." },
  { value: "sdr", name: "SDR", help: "Standard dynamic range." },
  {
    value: "lost",
    name: "HDR not kept",
    help: "An HDR file that isn't a JPEG with HDR: the site gets it as SDR.",
  },
];

/**
 * The names of a client gallery's three downloads, as its Download menu has them: one table, so a
 * new name reaches every place the app says it.
 */
export const DOWNLOAD_NAMES = { share: "Share", screen: "Screen", print: "Print" } as const;

/** The File filter's value for a photo with a print file, after the print download's name. */
export const HAS_PRINT: Words<"print"> = {
  value: "print",
  name: `Has ${DOWNLOAD_NAMES.print.toLowerCase()} file`,
  help: "A 16-bit TIFF of the same name beside it, which client galleries offer to download.",
};

/** What the right column says of an HDR file whose HDR doesn't reach the site. */
export const NOT_KEPT = "HDR not kept. Export a JPEG with HDR from Lightroom to keep it.";

/** The long edge, in pixels, a photo needs to print well from its full-size download. */
export const PRINT_EDGE = 3000;

/** The right column's notes on a photo's files: never blocking, but for a print file alone. */
export const NOTES = {
  small: `Too small to print: under ${PRINT_EDGE} pixels on its long edge.`,
  printColor: "Re-export the print file as a 16-bit TIFF in Adobe RGB.",
  printAlone: "This print file has no JPEG export beside it, so it stays out of Sync.",
  noProfile: "No color profile: it is treated as sRGB.",
} as const;

/** A photo's dynamic range; none for a film, PDF or other file. */
export const rangeOf = (p: Picture): Range | undefined => {
  if (typeOf(p) !== "photo") return undefined;
  if (p.stack) return p.stack.range === "hdr" ? "hdr" : p.stack.range === "lost" ? "lost" : "sdr";
  return p.cloud?.hdr ? "hdr" : "sdr";
};

/** Whether a photo has a print file beside it. */
export const hasPrint = (p: Picture): boolean => p.stack?.print !== undefined;

/** Whether a photo is a print file alone, which Sync holds back. */
export const printAlone = (p: Picture): boolean =>
  /\.tiff?$/i.test(p.stack?.id ?? "") && p.stack?.print === undefined;

/** A profile's name as the right column says it: sRGB for a picture with none. */
const profileWords = (profile: string | undefined): string =>
  profile === undefined ? "sRGB" : profile === "sP3C" ? "Display P3" : profile;

/**
 * A photo's color as the right column says it: its profile, bits and range ("Display P3 · 8-bit ·
 * HDR"), and its print file's ("Adobe RGB (1998) · 16-bit TIFF (print)"). None for a photo with no
 * local file.
 */
export const colorLines = (p: Picture): string[] => {
  const range = rangeOf(p);
  const color = p.stack?.color;
  if (!range || !p.stack || !color) return [];
  const lines = [
    [
      profileWords(color.profile),
      ...(color.bits ? [`${color.bits}-bit`] : []),
      (RANGES.find((r) => r.value === range) as Words<Range>).name,
    ].join(" · "),
  ];
  const { print } = p.stack;
  if (print)
    lines.push(
      [
        profileWords(print.profile),
        `${print.bits ? `${print.bits}-bit ` : ""}TIFF (${DOWNLOAD_NAMES.print.toLowerCase()})`,
      ].join(" · "),
    );
  return lines;
};

/** The notes on a photo's files, in the right column's words; none for a photo with no file here. */
export const notesOf = (p: Picture): string[] => {
  if (!p.stack || typeOf(p) !== "photo") return [];
  if (printAlone(p)) return [NOTES.printAlone];
  const { color, print, width, height } = p.stack;
  const notes: string[] = [];
  if (rangeOf(p) === "lost") notes.push(NOT_KEPT);
  if (width && height && Math.max(width, height) < PRINT_EDGE) notes.push(NOTES.small);
  if (print && (print.bits !== 16 || !/adobe rgb|prophoto/i.test(print.profile ?? "")))
    notes.push(NOTES.printColor);
  if (color && color.profile === undefined) notes.push(NOTES.noProfile);
  return notes;
};
