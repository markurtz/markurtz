// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Which hero art (src/assets/art/heroes) each page shows.
 *
 * @module
 */

/** Hero art for each section page; any other page uses the marker k. */
const HERO_ART: Record<string, string> = {
  "professional/": "professional",
  "professional/software/": "software",
  "professional/research/": "research",
  "professional/speaking/": "speaking",
  "workshop/": "workshop",
  "workshop/builds/": "builds",
  "workshop/designs/": "designs",
  "workshop/code/": "code",
  "studio/": "studio",
  "blog/": "blog",
  "blog/explainers/": "blog",
  "blog/notes/": "blog",
  "about/": "about",
  "toolkit/": "toolkit",
};

/** The art key every other page uses. */
export const DEFAULT_ART = "home";

/** Every hero art key. */
/** Studio's map and place pages are views of Studio, so they show its camera. */
const STUDIO_VIEWS = /^studio\/(?:map|places)\//;

export const ART_KEYS: ReadonlySet<string> = new Set([...Object.values(HERO_ART), DEFAULT_ART]);

/**
 * The hero art for a page.
 *
 * @param path The page's path inside the site.
 * @param art The art the page asks for, if any.
 * @returns The art's key.
 */
export const heroArt = (path: string, art?: string): string =>
  art ?? HERO_ART[path] ?? (STUDIO_VIEWS.test(path) ? "studio" : DEFAULT_ART);
