// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Tags as Lightroom keeps them, for the media command, the site and the client portal alike (no
 * dependencies, so the portal's script stays small).
 *
 * A file's tags fall in three groups, the top-level keywords of Lightroom's tree: who is in it
 * (people and pets), what it shows, and the scene (a trip's theme, or a part of a wedding day). A
 * tag is its path under its group, levels split by `|` as Lightroom writes them, such as
 * `Animals|Birds|Penguin`; its last level is its name, and every level above it is a tag too.
 *
 * A level in square brackets, such as `[Clients]`, only organizes Lightroom's tree: it never
 * leaves the files, so `Who > [Clients] > Smith wedding > Ana` is `Smith wedding|Ana` everywhere.
 *
 * @module
 */

/** The tag groups, in the order they are listed. */
export const TAG_GROUPS = ["who", "what", "scene"] as const;

/** A tag group. */
export type TagGroup = (typeof TAG_GROUPS)[number];

/** A file's tags, by group. */
export type Tags = { readonly [G in TagGroup]?: readonly string[] | undefined };

/** A path's levels, trimmed, with empty ones dropped. */
const partsOf = (path: string): string[] =>
  path
    .split("|")
    .map((level) => level.trim())
    .filter(Boolean);

/** A tag's name: the last level of its path. */
export const tagLeaf = (path: string): string => partsOf(path).at(-1) ?? path.trim();

/** A tag's top level: `Ceremony` for `Ceremony|Vows`. */
export const tagTop = (path: string): string => partsOf(path)[0] ?? "";

/** A path and every level above it, from the top: `A|B` is `A` and `A|B`. */
export const levelsOf = (path: string): string[] =>
  partsOf(path).map((_, i, all) => all.slice(0, i + 1).join("|"));

/** Every level of several paths, each once, in the order they come. */
export const allLevels = (paths: readonly string[] | undefined): string[] => [
  ...new Set((paths ?? []).flatMap(levelsOf)),
];

/** Whether a tag is `path` or under it, by name, ignoring case. */
export const isUnder = (tag: string, path: string): boolean => {
  const [t, p] = [partsOf(tag).join("|").toLowerCase(), partsOf(path).join("|").toLowerCase()];
  return t === p || t.startsWith(`${p}|`);
};

/** Whether a level only organizes Lightroom's tree: its name in square brackets. */
const organizing = (level: string): boolean => /^\[.*\]$/.test(level);

/** A path as it leaves the files: its organizing levels dropped; empty when nothing is left. */
export const publicPath = (path: string): string =>
  partsOf(path)
    .filter((level) => !organizing(level))
    .join("|");

/** Paths as they leave the files, each once, with any left empty dropped. */
export const publicPaths = (paths: readonly string[] | undefined): string[] => [
  ...new Set((paths ?? []).map(publicPath).filter(Boolean)),
];

/**
 * Whether a Who tag names a pet, under Who's Pets branch, which needs no model release. Levels
 * that only organize Lightroom's tree don't count: `[Animals]|Pets|Rex` is a pet.
 */
export const isPet = (path: string): boolean => tagTop(publicPath(path)).toLowerCase() === "pets";

/** Model release statuses, as IPTC names them. */
export const RELEASES = ["unlimited", "limited", "not needed", "none"] as const;

/** A model release status. */
export type Release = (typeof RELEASES)[number];

/**
 * The releases that let a public page name a person: a full one, or none needed. A limited
 * release ("Limited or Incomplete") may not cover the site, so it doesn't.
 */
export const RELEASED: ReadonlySet<Release> = new Set<Release>(["unlimited", "not needed"]);

/**
 * The people a public file names with no model release that covers it: its Who tags, pets aside,
 * unless its release is one of {@link RELEASED}.
 *
 * @param file The file's tags and release, as its record has them.
 * @returns The Who tags that can't be shown, or none.
 */
export const unreleased = (file: {
  readonly tags?: Tags | undefined;
  readonly release?: Release | undefined;
}): string[] =>
  file.release && RELEASED.has(file.release)
    ? []
    : (file.tags?.who ?? []).filter((path) => publicPath(path) !== "" && !isPet(path));
