// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The kinds of entry Home shows as cards. It imports none of the site's runtime code, so the
 * build's own checks, and the tools that read them, can use the list.
 *
 * @module
 */

/** The kinds of record a home row shows. */
export type HomeKind = "software" | "talk" | "paper" | "project" | "studio" | "post";

/** The kind of Home card a hand-picked entry's address names, by the folder its kind keeps. */
export const PICKED: readonly (readonly [folder: string, kind: HomeKind, words: string])[] = [
  ["/professional/software/", "software", "software"],
  ["/professional/speaking/", "talk", "talks"],
  ["/professional/research/", "paper", "papers and patents"],
  ["/lab/projects/", "project", "projects"],
  ["/studio/albums/", "studio", "albums"],
  ["/blog/posts/", "post", "posts"],
];

/** The kinds Home shows, in words: "software, talks, … or posts". */
export const PICKED_WORDS = `${PICKED.slice(0, -1)
  .map(([, , words]) => words)
  .join(", ")} or ${PICKED.at(-1)?.[2] ?? ""}`;

/** The Home card an entry's address shows as, if Home has one. */
export const pickedKind = (address: string): HomeKind | undefined =>
  PICKED.find(([folder]) => address.startsWith(folder))?.[1];
