// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The shapes of the icon sources.
 *
 * @module
 */

/** Where a glyph sits in the set. */
export type Category = "controls" | "theme" | "sections" | "people" | "facts" | "brands";

/** What every glyph's source file says. */
interface About {
  /** Where it sits in the set. */
  readonly category: Category;
  /** Words to find it by. */
  readonly tags: readonly string[];
}

/** A glyph drawn as a graph: its lines, and any dots of its own. */
export interface Drawn extends About {
  /** The form, as polylines of "x,y" points on a 24-unit grid; "~" in front makes a smooth curve, "z" at the end closes it. */
  readonly p: readonly string[];
  /** Free-standing dots that are part of the picture (a keyhole, a marked day). */
  readonly d?: string;
  readonly brand?: never;
}

/** A brand's own outline, as SVG markup; a brand is not drawn as a graph. */
export interface Brand extends About {
  readonly brand: string;
  readonly p?: never;
  readonly d?: never;
}

/** One glyph's source file: a drawing or a brand's outline, never both and never neither. */
export type Source = Drawn | Brand;

/** The detail levels: sm is 20 px and below, md 21 to 28 px, lg above 28 px. */
export type IconSize = "sm" | "md" | "lg";
