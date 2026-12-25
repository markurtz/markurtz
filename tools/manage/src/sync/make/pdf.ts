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

import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { type Copies, QUALITY, webCopies, WIDTHS } from "./image.ts";

/**
 * How a PDF's cover is made. A new way gives every PDF a new version, so a rerun remakes its
 * cover under a new address.
 */
export const MADE_PDF = `cover-webp-q${QUALITY}`;

const run = promisify(execFile);

/** How long Quick Look gets to draw a page, in milliseconds. */
const QUICK_LOOK_MS = 60_000;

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
export const drawCover = async (
  pdf: string,
  dir: string,
  platform = process.platform,
  signal?: AbortSignal,
): Promise<string> => {
  const pdftoppm = process.env["MEDIA_PDFTOPPM"];
  if (pdftoppm || platform !== "darwin") {
    const out = join(dir, "cover");
    const args = ["-png", "-f", "1", "-l", "1", "-singlefile", "-scale-to", String(COVER_SIZE)];
    try {
      await run(pdftoppm ?? "pdftoppm", [...args, pdf, out], { signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(
        `could not draw ${pdf}'s first page: sync PDFs on your Mac, or install poppler's pdftoppm (${(error as Error).message.split("\n")[0]})`,
        { cause: error },
      );
    }
    return `${out}.png`;
  }
  /* v8 ignore start -- macOS only */
  // Quick Look can hang on a broken PDF: it is given a minute, then cut off.
  await run("qlmanage", ["-t", "-s", String(COVER_SIZE), "-o", dir, pdf], {
    signal,
    timeout: QUICK_LOOK_MS,
  });
  const png = readdirSync(dir).find((f) => f.endsWith(".png"));
  if (!png) throw new Error(`Quick Look drew no picture of ${pdf}'s first page`);
  return join(dir, png);
  /* v8 ignore stop */
};

/**
 * Makes a PDF's cover copies and preview, with no metadata in them, in a scratch folder the caller
 * deletes once they are sent.
 */
export const makeCover = async (pdf: string, dir: string, signal?: AbortSignal): Promise<Copies> =>
  webCopies(await drawCover(pdf, dir, process.platform, signal), dir);
