// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A picture's state with the album open, as three separate answers of three values each: where
 * it is (Location), whether the album takes it (Selection), and what the next Sync does with it
 * (Sync). A picture that will change, or would but can't, also has a kind of change: New, Edited
 * or Removing. Whether a picture is public, for a client, or a draft is the album's, not the
 * picture's, so it is none of these.
 *
 * @module
 */

import type { AlbumId, Picture, Status } from "../api.ts";

/**
 * A picture's status with an album: its local files' standing there, else what the cloud has
 * (a draft, or on the site). A picture with neither has none.
 */
export const statusOf = (p: Picture, album: AlbumId | undefined): Status | undefined => {
  const own = p.stack?.standings.find((s) => s.to === album)?.status;
  if (own) return own;
  if (!p.cloud) return undefined;
  if (p.cloud.ref.album.startsWith("studio/clients/")) return "client";
  return p.cloud.draft ? "draft" : "public";
};

/** Where a picture is: on this Mac and the site, this Mac only, or the site only. */
export type Location = "both" | "mac" | "site";

/** Whether the album takes a picture: included, skipped by its folder's rule, or excluded by hand. */
export type Selection = "included" | "skipped" | "excluded";

/** What the next Sync does with a picture: nothing, a change, or a change it can't make yet. */
export type Sync = "current" | "pending" | "blocked";

/** The kind of change a pending or blocked picture has. */
export type Kind = "new" | "edited" | "removing";

/** A value's name and what it means. */
export interface Words<T extends string> {
  readonly value: T;
  readonly name: string;
  readonly help: string;
}

/** Location's values, in order. */
export const LOCATIONS: readonly Words<Location>[] = [
  { value: "both", name: "Mac and site", help: "A file on this Mac and a copy on the site." },
  { value: "mac", name: "Mac only", help: "Nothing on the site yet." },
  { value: "site", name: "Site only", help: "Drive unplugged, or only ever uploaded." },
];

/** Selection's values, in order. */
export const SELECTIONS: readonly Words<Selection>[] = [
  { value: "included", name: "Included", help: "Part of the album." },
  { value: "skipped", name: "Skipped", help: "The folder's Include rule leaves it out." },
  { value: "excluded", name: "Excluded", help: "You left it out by hand." },
];

/** Why a file of a kind the album doesn't take is skipped. */
export const KIND_SKIPPED = "This album doesn't take this kind of file.";

/** Why a picture in a folder left out of the album is skipped. */
export const FOLDER_SKIPPED = "Its folder is left out of the album.";

/** Sync's values, in order. */
export const SYNCS: readonly Words<Sync>[] = [
  { value: "current", name: "Up to date", help: "Nothing to do." },
  { value: "pending", name: "Pending", help: "Will change at the next Sync." },
  { value: "blocked", name: "Blocked", help: "Would change, but something required is missing." },
];

/** The kinds of change, in order. */
export const KINDS: readonly Words<Kind>[] = [
  { value: "new", name: "New", help: "No copy on the site yet." },
  { value: "edited", name: "Edited", help: "On both, and they differ." },
  { value: "removing", name: "Removing", help: "On the site, no longer included." },
];

/** A value's words, by value. */
const byValue = <T extends string>(words: readonly Words<T>[]): Readonly<Record<T, Words<T>>> =>
  Object.fromEntries(words.map((w) => [w.value, w])) as Record<T, Words<T>>;

/** Each group's words, by value. */
export const LOCATION_WORDS = byValue(LOCATIONS);
export const SELECTION_WORDS = byValue(SELECTIONS);
export const SYNC_WORDS = byValue(SYNCS);
export const KIND_WORDS = byValue(KINDS);

/** The standing of a picture's own files with an album, if it has files here and one. */
const ownStatus = (p: Picture, album: AlbumId | undefined): Status | undefined =>
  p.stack?.standings.find((s) => s.to === album)?.status;

/** Where a picture is. */
export const locationOf = (p: Picture): Location =>
  !p.stack ? "site" : p.where === "both" ? "both" : "mac";

/**
 * Whether the album takes a picture: excluded when a file's name is on its folder's skip list;
 * skipped when the folder's Include rule leaves it out or now drops it, or the album doesn't take
 * its kind of file; else included, as every site-only picture is. None while the album couldn't
 * be checked (`checked` false), or for files the check gave no answer for.
 */
export const selectionOf = (
  p: Picture,
  album: AlbumId | undefined,
  checked = true,
): Selection | undefined => {
  if (!checked) return undefined;
  if (!p.stack) return "included";
  const own = ownStatus(p, album);
  if (own === "not selected" || own === "deselected") return "skipped";
  if (own) return "included";
  if (p.outOf === "skip") return "excluded";
  return p.outOf === "kind" || p.outOf === "folder" ? "skipped" : undefined;
};

/** Why a picture has its Selection, in one line: the kind line for a kind the album doesn't take. */
export const selectionHelpOf = (
  p: Picture,
  album: AlbumId | undefined,
  checked = true,
): string | undefined => {
  const selection = selectionOf(p, album, checked);
  if (selection === undefined) return undefined;
  if (p.outOf === "kind") return KIND_SKIPPED;
  return p.outOf === "folder" ? FOLDER_SKIPPED : SELECTION_WORDS[selection].help;
};

/**
 * What the next Sync does with a picture. A file missing from the site's storage is a problem.
 * None while the album couldn't be checked.
 */
export const syncOf = (
  p: Picture,
  album: AlbumId | undefined,
  checked = true,
): Sync | undefined => {
  if (!checked) return undefined;
  const own = ownStatus(p, album);
  // Files the check gave no answer for have none here either.
  if (p.stack && !own && !p.outOf) return undefined;
  if (own === "blocked") return "blocked";
  return own === "ready" || own === "changed" || own === "deselected" ? "pending" : "current";
};

/**
 * The kind of change a picture has, if pending or blocked: a blocked one is new or edited by
 * whether the site has a copy.
 */
export const kindOf = (p: Picture, album: AlbumId | undefined): Kind | undefined => {
  const own = ownStatus(p, album);
  if (own === "ready") return "new";
  if (own === "changed") return "edited";
  if (own === "deselected") return "removing";
  if (own === "blocked") return p.where === "both" ? "edited" : "new";
  return undefined;
};

/** Whether the record has a file of the picture that the site's storage lacks. */
export const missingOnSite = (p: Picture, album: AlbumId | undefined): boolean =>
  ownStatus(p, album) === "missing";

/**
 * A picture's values in words, such as "Mac only · Included · New" or "Blocked: Edited"; only
 * where it is while the album couldn't be checked.
 */
export const stateWords = (p: Picture, album: AlbumId | undefined, checked = true): string => {
  const selection = selectionOf(p, album, checked);
  const sync = syncOf(p, album, checked);
  const kind = kindOf(p, album);
  const syncWords =
    sync === undefined
      ? undefined
      : sync === "current" || !kind
        ? SYNC_WORDS[sync].name
        : sync === "pending"
          ? KIND_WORDS[kind].name
          : `${SYNC_WORDS[sync].name}: ${KIND_WORDS[kind].name}`;
  return [
    LOCATION_WORDS[locationOf(p)].name,
    ...(selection ? [SELECTION_WORDS[selection].name] : []),
    ...(syncWords ? [syncWords] : []),
  ].join(" · ");
};
