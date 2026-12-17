// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `@markurtz/icons`: the site's drawn icons as a library. One source file per glyph in
 * `src/glyphs/`, one renderer for all of them, inline SVG for pages, and a build that writes each
 * icon as an SVG file, a sprite and the typed names to `dist/`.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { ALIASES } from "./aliases.ts";
import { glyph, resolve, SOURCES } from "./render.ts";
import type { Category, IconSize, Source } from "./types.ts";

export { ALIASES } from "./aliases.ts";
export { DEFAULT_WEIGHT, dotsOf, glyph, resolve, runsOf, SLANT_DEG, WEIGHTS } from "./render.ts";
export type { Category, IconSize, Source } from "./types.ts";

/** Every glyph's own name. */
export const GLYPH_NAMES: readonly string[] = Object.keys(SOURCES).toSorted();

/** Every name an icon answers to: the glyphs' own and their aliases. */
export const ICON_NAMES: readonly string[] = [...GLYPH_NAMES, ...Object.keys(ALIASES)].toSorted();

/** One icon as the gallery and the build list it. */
export interface IconInfo {
  readonly name: string;
  readonly category: Category;
  readonly tags: readonly string[];
  /** The other names that draw it. */
  readonly aliases: readonly string[];
}

/** Every glyph with its category, tags and aliases, by category and then name. */
export const ICONS: readonly IconInfo[] = GLYPH_NAMES.map((name) => {
  const source = SOURCES[name] as Source;
  return {
    name,
    category: source.category,
    tags: source.tags,
    aliases: Object.entries(ALIASES)
      .filter(([, to]) => to === name)
      .map(([alias]) => alias),
  };
});

/** Escapes text for an attribute. */
const attr = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * An inline icon. Decorative unless a label is given.
 *
 * @param name Glyph or alias name.
 * @param label Accessible name; empty for decorative icons.
 * @param size Detail level; the rendered size still comes from CSS.
 * @returns The SVG markup.
 * @throws On a name the library does not have.
 */
export const icon = (name: string, label = "", size: IconSize = "sm"): string =>
  `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="20" height="20" ${
    label ? `role="img" aria-label="${attr(label)}"` : 'aria-hidden="true"'
  } focusable="false">${glyph(name, size)}</svg>`;

/**
 * One icon drawn from the sprite: the page holds only a `<use>` reference, and the browser fetches
 * and caches the sprite once for every page. Decorative unless a label is given.
 *
 * @param name Glyph or alias name.
 * @param label Accessible name; empty for decorative icons.
 * @param href The sprite's address, as the site serves it.
 * @returns The SVG markup.
 * @throws On a name the library does not have.
 */
export const iconUse = (name: string, label: string, href: string): string => {
  const key = resolve(name);
  if (!SOURCES[key]) throw new Error(`Unknown icon: ${name}`);
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="20" height="20" ${
    label ? `role="img" aria-label="${attr(label)}"` : 'aria-hidden="true"'
  } focusable="false"><use href="${attr(href)}#${key}"/></svg>`;
};

/**
 * One icon as a standalone SVG file.
 *
 * @param name Glyph or alias name.
 * @param size Detail level.
 * @returns The file's text.
 */
export const svgFile = (name: string, size: IconSize = "sm"): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${glyph(name, size)}</svg>\n`;

/**
 * Every glyph as a `<symbol>` in one sprite, used as `<svg><use href="sprite.svg#name"/></svg>`.
 *
 * @param size Detail level.
 * @returns The sprite's text.
 */
export const sprite = (size: IconSize = "sm"): string =>
  `<svg xmlns="http://www.w3.org/2000/svg">${GLYPH_NAMES.map(
    (name) =>
      `<symbol id="${name}" viewBox="0 0 24 24" overflow="visible">${glyph(name, size)}</symbol>`,
  ).join("")}</svg>\n`;

/**
 * The sprite's path under the site: with the bundled files in `_astro/`, named by a hash of its
 * content so a changed sprite gets a new address and a cached one is never stale.
 */
export const SPRITE_FILE = `_astro/icons.${createHash("sha256").update(sprite()).digest("hex").slice(0, 10)}.svg`;
