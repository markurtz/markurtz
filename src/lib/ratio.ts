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
