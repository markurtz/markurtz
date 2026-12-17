// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A gallery photo's aspect-ratio class, on its own so browser scripts (the client portal) can use
 * it without the content behind the rest of src/lib/gallery.ts.
 *
 * @module
 */

/** How finely a gallery photo's aspect ratio is kept: to the nearest 1/20. */
export const RATIO_STEPS = 20;
/** The narrowest and widest ratios the gallery has a class for, in steps (0.3 and 3). */
export const RATIO_MIN = 6;
export const RATIO_MAX = 60;

/**
 * The class that sizes a gallery photo by its aspect ratio, such as `r-30` for 3:2. The ratio is a
 * class rather than a style attribute so the CSP needs no 'unsafe-inline'; the
 * rules for every class are in 11-studio.css.
 */
export const ratioClass = (ratio: number): string =>
  `r-${Math.min(RATIO_MAX, Math.max(RATIO_MIN, Math.round(ratio * RATIO_STEPS)))}`;

/**
 * A photo's place in an album's three-column grid, as classes: `pg-1` to `pg-3` columns wide (its
 * priority; a portrait photo at most two), and `pg-l` or `pg-p` for its height (a landscape photo
 * is as many rows tall as it is wide, a portrait one twice that). The rules are in 11-studio.css.
 *
 * @param ratio Width over height.
 * @param priority 1 (the default), 2 or 3.
 */
export const gridClass = (ratio: number, priority = 1): string =>
  `pg-${gridSpan(ratio, priority)} ${ratio < 1 ? "pg-p" : "pg-l"}`;

/** How many of the grid's three columns a photo spans (see gridClass). */
export const gridSpan = (ratio: number, priority = 1): number =>
  Math.min(Math.max(1, Math.round(priority)), ratio < 1 ? 2 : 3);

/** The album grid's widest: the 1200px frame less its 32px padding each side. */
const GRID_MAX = 1136;

/**
 * A grid photo's `sizes`, from the columns it spans: on phones the grid has two columns (a
 * one-column photo is half the window, a wider one all of it), else three, up to the frame's width.
 */
export const gridSizes = (ratio: number, priority = 1): string => {
  const span = gridSpan(ratio, priority);
  const narrow = span === 1 ? 50 : 100;
  return `(max-width: 600px) ${narrow}vw, (min-width: 1200px) ${Math.round((GRID_MAX * span) / 3)}px, ${Math.ceil((100 * span) / 3)}vw`;
};
