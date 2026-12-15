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
export const gridClass = (ratio: number, priority = 1): string => {
  const portrait = ratio < 1;
  const wide = Math.min(Math.max(1, Math.round(priority)), portrait ? 2 : 3);
  return `pg-${wide} ${portrait ? "pg-p" : "pg-l"}`;
};
