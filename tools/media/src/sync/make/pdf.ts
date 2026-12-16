// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A PDF's cover: its first page drawn as a picture, then made into the same WebP copies and
 * preview a picture gets. The PDF itself goes up as it is.
 *
 * On a Mac the page is drawn by Quick Look (`qlmanage`), which draws the page's own lines at the
 * size asked for. Elsewhere poppler's `pdftoppm` does it; MEDIA_PDFTOPPM names another one.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Copies, QUALITY, webCopies, WIDTHS } from "./image.ts";

/**
 * How a PDF's cover is made. A new way gives every PDF a new version, so a rerun remakes its
 * cover under a new address.
 */
export const MADE_PDF = `cover-webp-q${QUALITY}`;

/** The long side the first page is drawn at, in pixels: the widest copy the site asks for. */
export const COVER_SIZE = Math.max(...WIDTHS);

/**
 * Draws a PDF's first page as a PNG.
 *
 * @param pdf The PDF.
 * @param dir The scratch folder the PNG goes in.
 * @param platform The system it runs on.
 * @returns The PNG.
 */
export const drawCover = (pdf: string, dir: string, platform = process.platform): string => {
  const pdftoppm = process.env["MEDIA_PDFTOPPM"];
  if (pdftoppm || platform !== "darwin") {
    const out = join(dir, "cover");
    const args = ["-png", "-f", "1", "-l", "1", "-singlefile", "-scale-to", String(COVER_SIZE)];
    try {
      execFileSync(pdftoppm ?? "pdftoppm", [...args, pdf, out], { stdio: "pipe" });
    } catch (error) {
      throw new Error(
        `could not draw ${pdf}'s first page: sync PDFs on your Mac, or install poppler's pdftoppm (${(error as Error).message.split("\n")[0]})`,
        { cause: error },
      );
    }
    return `${out}.png`;
  }
  /* v8 ignore start -- macOS only */
  execFileSync("qlmanage", ["-t", "-s", String(COVER_SIZE), "-o", dir, pdf], { stdio: "ignore" });
  const png = readdirSync(dir).find((f) => f.endsWith(".png"));
  if (!png) throw new Error(`Quick Look drew no picture of ${pdf}'s first page`);
  return join(dir, png);
  /* v8 ignore stop */
};

/** Makes a PDF's cover copies and preview, with no metadata in them. */
export const makeCover = async (pdf: string): Promise<Copies> => {
  const dir = mkdtempSync(join(tmpdir(), "media-cover-"));
  return webCopies(drawCover(pdf, dir), dir);
};
