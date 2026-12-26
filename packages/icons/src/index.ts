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
import { glyph, type GlyphName, isGlyph, resolve, SOURCES } from "./render.ts";
import type { Category, IconSize } from "./types.ts";

export { ALIASES } from "./aliases.ts";
export { glyph, resolve, WEIGHTS } from "./render.ts";
export type { GlyphName } from "./render.ts";
export type { Brand, Category, Drawn, IconSize, Source } from "./types.ts";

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
export const GLYPH_NAMES: readonly GlyphName[] = (Object.keys(SOURCES) as GlyphName[]).toSorted();

/** Every name an icon answers to: the glyphs' own and their aliases. */
export const ICON_NAMES: readonly IconName[] = [
  ...GLYPH_NAMES,
  ...(Object.keys(ALIASES) as (keyof typeof ALIASES)[]),
].toSorted();

/**
 * A name read from content or data, checked: the type a literal name gets from `IconName`.
 *
 * @param name The name as read.
 * @returns It, as an icon name.
 * @throws On a name the library does not have, so a page that names one fails its build.
 */
export const iconName = (name: string): IconName => {
  if (!(ICON_NAMES as readonly string[]).includes(name)) throw new Error(`Unknown icon: ${name}`);
  return name as IconName;
};

/** One icon as the gallery lists it. */
export interface IconInfo {
  readonly name: GlyphName;
  readonly category: Category;
  readonly tags: readonly string[];
  /** The other names that draw it. */
  readonly aliases: readonly (keyof typeof ALIASES)[];
}

/** Every glyph with its category, tags and aliases, by category (as CATEGORIES lists them) and then name. */
export const ICONS: readonly IconInfo[] = GLYPH_NAMES.map((name): IconInfo => {
  const source = SOURCES[name];
  return {
    name,
    category: source.category,
    tags: source.tags,
    aliases: (Object.keys(ALIASES) as (keyof typeof ALIASES)[]).filter(
      (alias) => ALIASES[alias] === name,
    ),
  };
}).toSorted((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));

/** Escapes text for an attribute. */
const attr = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The size, in pixels, an icon of each detail level has on its own: one its level is meant for. */
export const DRAWN_PX: Readonly<Record<IconSize, number>> = { sm: 20, md: 28, lg: 48 };

/** The attributes that announce an icon with a label, or hide it when the label is blank. */
const named = (label: string): string =>
  label.trim() ? `role="img" aria-label="${attr(label.trim())}"` : 'aria-hidden="true"';

/**
 * An inline icon. Decorative unless a label is given.
 *
 * @param name Glyph or alias name; `iconName` checks one read from content or data.
 * @param label Accessible name; empty for decorative icons.
 * @param size Detail level, which also sets the size the icon has before any CSS (DRAWN_PX). A
 *   brand's outline is the same at every level.
 * @returns The SVG markup.
 * @throws On a name the library does not have.
 */
export const icon = (name: IconName, label = "", size: IconSize = "sm"): string =>
  `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="${DRAWN_PX[size]}" height="${DRAWN_PX[size]}" ${named(label)} focusable="false">${glyph(name, size)}</svg>`;

/**
 * One icon drawn from the sprite: the page holds only a `<use>` reference, and the browser fetches
 * and caches the sprite once for every page. Decorative unless a label is given.
 *
 * @param name Glyph or alias name; `iconName` checks one read from content or data.
 * @param label Accessible name; empty for decorative icons.
 * @param href The sprite's address, as the site serves it.
 * @returns The SVG markup.
 * @throws On a name the library does not have.
 */
export const iconUse = (name: IconName, label: string, href: string): string => {
  const key = resolve(name);
  if (!isGlyph(key)) throw new Error(`Unknown icon: ${name}`);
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
