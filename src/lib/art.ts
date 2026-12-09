// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Which hero art (media/art/heroes) each page shows, and the subjects a page's art needs.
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
  "about/": "about",
};

/** The art key every other page uses. */
export const DEFAULT_ART = "home";

/** Every hero art key. */
export const ART_KEYS: ReadonlySet<string> = new Set([...Object.values(HERO_ART), DEFAULT_ART]);

/**
 * The hero art for a page.
 *
 * @param path The page's path inside the site.
 * @param art The art the page asks for, if any.
 * @returns The art's key.
 */
export const heroArt = (path: string, art?: string): string => art ?? HERO_ART[path] ?? DEFAULT_ART;

/** The art subjects a page's HTML shows, so it loads only their scripts. */
export const artSubjects = (html: string): string[] => [
  ...new Set(
    [...html.matchAll(/data-(?:page-art|sc-hand)="([a-z0-9-]+)"/g)].map((m) => m[1] as string),
  ),
];
