// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the photo galleries show: one photo, one moment on a timeline, and the words each photo's
 * share buttons copy.
 *
 * @module
 */

import { fill } from "./cards";
import { esc, plain } from "./html";

/** One photo in a gallery: its key and its 0-based number in the work. */
export interface GalleryItem {
  readonly key: string;
  readonly n: number;
}

/** One moment on a photo timeline. */
export interface Moment {
  readonly id: string;
  readonly label: string;
  readonly sub?: string;
  readonly at: number;
  readonly items: readonly GalleryItem[];
}

/** The width of an embed's frame. */
export const EMBED_WIDTH = 960;

/**
 * The iframe the Embed button copies, into someone else's page, so every value in it is escaped.
 *
 * @param embed The item's embed page, absolute.
 * @param title The item's title.
 * @param ratio Width over height.
 */
export const embedFrame = (embed: string, title: string, ratio: number): string => {
  const h = Math.round(EMBED_WIDTH / ratio);
  const name = fill("share.frameTitle", { title: plain(title) });
  return `<iframe src="${esc(embed)}" width="${EMBED_WIDTH}" height="${h}" style="border:0;width:100%;height:auto;aspect-ratio:${EMBED_WIDTH}/${h}" title="${esc(name)}" loading="lazy" allowfullscreen></iframe>`;
};

/** The credit line the More menu copies. */
export const creditLine = (title: string, film: boolean, url: string): string =>
  fill("share.credit", {
    title: plain(title),
    kind: fill(film ? "share.film" : "share.photo", {}),
    url,
  });

/** How finely a gallery photo's aspect ratio is kept: to the nearest 1/20. */
export const RATIO_STEPS = 20;
/** The narrowest and widest ratios the gallery has a class for, in steps (0.3 and 3). */
export const RATIO_MIN = 6;
export const RATIO_MAX = 60;

/**
 * The class that sizes a gallery photo by its aspect ratio, such as `r-30` for 3:2. The ratio is a
 * class rather than a style attribute so the CSP needs no 'unsafe-inline' (site-source N-020); the
 * rules for every class are in 11-studio.css.
 */
export const ratioClass = (ratio: number): string =>
  `r-${Math.min(RATIO_MAX, Math.max(RATIO_MIN, Math.round(ratio * RATIO_STEPS)))}`;
