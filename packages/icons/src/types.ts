// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The shapes of the icon sources.
 *
 * @module
 */

/** Where a glyph sits in the set. */
export type Category = "controls" | "theme" | "sections" | "people" | "facts" | "brands";

/** One glyph's source file. */
export interface Source {
  /** Where it sits in the set. */
  readonly category: Category;
  /** Words to find it by. */
  readonly tags: readonly string[];
  /** The form, as polylines of "x,y" points on a 24-unit grid; "~" in front makes a smooth curve, "z" at the end closes it. */
  readonly p?: readonly string[];
  /** Free-standing dots that are part of the picture (a keyhole, a marked day). */
  readonly d?: string;
  /** Joints from earlier versions, kept for reference and not drawn. */
  readonly n?: string;
  /** Marker points from earlier versions, kept for reference and not drawn. */
  readonly m?: string;
  /** The marker's point from earlier versions, kept for reference and not drawn. */
  readonly k?: string;
  /** A brand's own outline, as SVG markup; a brand is not drawn as a graph. */
  readonly brand?: string;
}

/** The detail levels: sm is 20 px and below, md 21 to 28 px, lg above 28 px. */
export type IconSize = "sm" | "md" | "lg";
