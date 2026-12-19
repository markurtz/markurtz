// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `@markurtz/icons`: the site's drawn icons as a library. One source file per glyph in
 * `src/glyphs/`, one renderer for all of them, inline SVG for pages and one sprite. Nothing here
 * needs Node, so a browser bundle can use it; the sprite's hashed file name is in
 * `src/astro/sprite-file.ts`.
 *
 * @module
 */

import { ALIASES } from "./aliases.ts";
import { glyph, type GlyphName, resolve, SOURCES } from "./render.ts";
import type { Category, IconSize, Source } from "./types.ts";

export { ALIASES } from "./aliases.ts";
export { glyph, resolve, WEIGHTS } from "./render.ts";
export type { GlyphName } from "./render.ts";
export type { Category, IconSize, Source } from "./types.ts";

/** Every name an icon answers to, as a type: a glyph's own name or an alias. */
export type IconName = GlyphName | keyof typeof ALIASES;

/** The order the categories are listed in. */
export const CATEGORIES: readonly Category[] = [
  "sections",
  "controls",
  "facts",
  "people",
  "theme",
  "brands",
];

/** Every glyph's own name. */
export const GLYPH_NAMES: readonly string[] = Object.keys(SOURCES).toSorted();

/** Every name an icon answers to: the glyphs' own and their aliases. */
export const ICON_NAMES: readonly string[] = [...GLYPH_NAMES, ...Object.keys(ALIASES)].toSorted();

/**
 * A name read from content or data, checked: the type a literal name gets from `IconName`.
 *
 * @param name The name as read.
 * @returns It, as an icon name.
 * @throws On a name the library does not have, so a page that names one fails its build.
 */
export const iconName = (name: string): IconName => {
  if (!ICON_NAMES.includes(name)) throw new Error(`Unknown icon: ${name}`);
  return name as IconName;
};

/** One icon as the gallery lists it. */
export interface IconInfo {
  readonly name: string;
  readonly category: Category;
  readonly tags: readonly string[];
  /** The other names that draw it. */
  readonly aliases: readonly string[];
}

/** Every glyph with its category, tags and aliases, by category (as CATEGORIES lists them) and then name. */
export const ICONS: readonly IconInfo[] = GLYPH_NAMES.map((name): IconInfo => {
  const source = SOURCES[name] as Source;
  return {
    name,
    category: source.category,
    tags: source.tags,
    aliases: Object.entries(ALIASES)
      .filter(([, to]) => to === name)
      .map(([alias]) => alias),
  };
}).toSorted((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));

/** Escapes text for an attribute. */
const attr = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The attributes that announce an icon with a label, or hide it when the label is blank. */
const named = (label: string): string =>
  label.trim() ? `role="img" aria-label="${attr(label.trim())}"` : 'aria-hidden="true"';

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
  `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="20" height="20" ${named(label)} focusable="false">${glyph(name, size)}</svg>`;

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
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="20" height="20" ${named(label)} focusable="false"><use href="${attr(href)}#${key}"/></svg>`;
};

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
