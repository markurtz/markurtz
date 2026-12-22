// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the filter and each picture's marks know about a picture besides its own facts: whether an
 * unsaved edit, a suggestion or a site edit not yet in its files waits for it, whether it shares
 * its pixels with another, and what it is missing or has wrong. Worked out for every picture at
 * once, so a bulk change over thousands of pictures costs one pass.
 *
 * @module
 */

import { isPet, RELEASED } from "@markurtz/media-contract/tags";
import { MADE_IN_CLOUD } from "../../app/albums/types.ts";
import type { AlbumId, AlbumMedia, Change, Picture, PictureRef } from "../api.ts";
import { lastName } from "../model.ts";
import { missingOnSite, selectionOf, syncOf } from "./states.ts";

/** What the collected changes say of one picture. */
export interface Touched {
  /** An edit made here waits for it. */
  readonly changed: boolean;
  /** A suggestion waits for it. */
  readonly suggestion: boolean;
  /** An edit made on the site waits to be copied into its files. */
  readonly siteEdit?: boolean;
}

/** What the filter and the marks know of the album's pictures besides their facts. */
export interface FilterContext {
  readonly album: AlbumId | undefined;
  /** What the collected changes say, by picture id; a picture named by none is left out. */
  readonly touched?: ReadonlyMap<string, Touched>;
  /** The pictures that share their pixels with another, by id. */
  readonly duplicates?: ReadonlySet<string>;
  /** Whether the album's files were checked against it; Selection and Sync need it. */
  readonly checked?: boolean;
}

/** The keys a picture is known by: each file, its cloud copy, its fingerprint. */
const keysOf = (ref: PictureRef): string[] => [
  ...ref.files.map((f) => `file:${f}`),
  ...(ref.cloud ? [`cloud:${ref.cloud.album}#${ref.cloud.entry}`] : []),
  ...(ref.fingerprint === undefined ? [] : [`print:${ref.fingerprint}`]),
];

/** A picture's own keys. */
const ownKeys = (p: Picture): string[] => {
  const fingerprint = p.stack?.fingerprint ?? p.cloud?.fingerprint;
  return keysOf({
    files: p.stack?.files.map((f) => f.file) ?? [],
    ...(p.cloud ? { cloud: p.cloud.ref } : {}),
    ...(fingerprint === undefined ? {} : { fingerprint }),
  });
};

/** Which pictures the collected changes name, by picture id; a picture named by none is left out. */
export const touchedOf = (
  changes: readonly Change[],
  pictures: readonly Picture[],
): ReadonlyMap<string, Touched> => {
  const byKey = new Map<string, string>();
  for (const p of pictures) for (const k of ownKeys(p)) byKey.set(k, p.id);
  const out = new Map<string, Touched>();
  for (const change of changes)
    for (const target of change.targets)
      for (const k of keysOf(target.ref)) {
        const id = byKey.get(k);
        if (id === undefined) continue;
        const was = out.get(id) ?? { changed: false, suggestion: false };
        out.set(
          id,
          change.reason === MADE_IN_CLOUD
            ? { ...was, siteEdit: true }
            : change.source === "suggestion"
              ? { ...was, suggestion: true }
              : { ...was, changed: true },
        );
      }
  return out;
};

/** The pictures of an album that share their pixels with another, by id. */
export const duplicatesOf = (media: AlbumMedia | undefined): ReadonlySet<string> => {
  const files = new Set(media?.duplicates.flatMap((d) => d.files) ?? []);
  if (!files.size) return new Set();
  return new Set(
    (media?.pictures ?? [])
      .filter((p) => p.stack?.files.some((f) => files.has(f.file)))
      .map((p) => p.id),
  );
};

/** What a picture is, by its leading file, else its cloud copy. */
export type PictureType = "photo" | "film" | "raw" | "pdf" | "other";

/** A picture's type: a camera's own 360 film counts as a film, a RAW with no export as RAW. */
export const typeOf = (p: Picture): PictureType => {
  const kind = p.stack?.files[0]?.kind ?? p.cloud?.kind;
  if (kind === "image") return "photo";
  if (kind === "video" || kind === "source") return "film";
  if (kind === "raw" || kind === "pdf") return kind;
  return "other";
};

/** Whether a picture is a photo or a film, which need alt text and releases. */
const seen = (p: Picture): boolean => {
  const type = typeOf(p);
  return type === "photo" || type === "film";
};

/** The people a picture names that no release covers. */
export const unreleased = (p: Picture): string[] =>
  p.facts.release && RELEASED.has(p.facts.release) ? [] : p.facts.who.filter((w) => !isPet(w));

/** The folder a picture's leading file is in; none for a picture only on the site. */
export const folderOf = (p: Picture): string | undefined => {
  const lead = p.stack?.files[0]?.file;
  return lead === undefined ? undefined : lead.slice(0, Math.max(0, lead.lastIndexOf("/"))) || "/";
};

/** A folder's name as a list shows it: its last part. */
export const folderName = (folder: string): string => lastName(folder);

/** One thing a picture can be missing or have wrong, with how to tell. */
export interface Issue {
  readonly id: string;
  /** Its name in a list, such as "Alt text". */
  readonly name: string;
  /** Whether it is something missing, or a problem with the files. */
  readonly kind: "missing" | "problem";
  readonly test: (p: Picture, context: FilterContext) => boolean;
}

/**
 * Whether a picture is a client gallery's: the open album's, or its cloud copy's when none is open.
 * A gallery is for the client alone, so it needs no alt text or model release.
 */
export const ofGallery = (p: Picture, album: AlbumId | undefined): boolean =>
  (album ?? p.cloud?.ref.album ?? "").startsWith("studio/clients/");

/** What a picture can be missing that the site needs, in the order they are named. */
export const MISSING_ISSUES: readonly Issue[] = [
  {
    id: "alt",
    name: "Alt text",
    kind: "missing",
    test: (p, { album }) => seen(p) && !ofGallery(p, album) && !p.facts.alt,
  },
  {
    id: "place",
    name: "Place",
    kind: "missing",
    test: (p) => p.facts.lat === undefined || p.facts.lon === undefined,
  },
  { id: "zone", name: "Time zone", kind: "missing", test: (p) => !p.facts.zone },
  { id: "taken", name: "Capture time", kind: "missing", test: (p) => !p.facts.taken },
  {
    id: "release",
    name: "Release",
    kind: "missing",
    test: (p, { album }) => seen(p) && !ofGallery(p, album) && unreleased(p).length > 0,
  },
];

/** What can be wrong with a picture's files. */
export const PROBLEM_ISSUES: readonly Issue[] = [
  {
    id: "missing-on-site",
    name: "Missing from storage",
    kind: "problem",
    test: (p, { album }) => missingOnSite(p, album),
  },
  {
    id: "duplicate",
    name: "Duplicates",
    kind: "problem",
    test: (p, { duplicates }) => duplicates?.has(p.id) === true,
  },
  {
    id: "disagree",
    name: "Files that disagree",
    kind: "problem",
    test: (p) => (p.stack?.disagree?.length ?? 0) > 0,
  },
  {
    id: "pair",
    name: "Missing its pair",
    kind: "problem",
    test: (p) => p.stack?.alone !== undefined,
  },
];

/** The selections whose pictures the site won't have: what they lack doesn't matter to it. */
const LEAVING: ReadonlySet<string> = new Set(["skipped", "excluded"]);

/**
 * What a picture is missing or has wrong, for its marks and Needs attention: nothing for one the
 * album doesn't take (Skipped or Excluded), as the site won't have it.
 */
export const issuesOf = (p: Picture, context: FilterContext): readonly Issue[] =>
  LEAVING.has(selectionOf(p, context.album, context.checked) ?? "included")
    ? []
    : [...MISSING_ISSUES, ...PROBLEM_ISSUES].filter((i) => i.test(p, context));

/** Whether a picture needs attention: blocked, or missing or wrong in anything it needs. */
export const needsAttention = (p: Picture, context: FilterContext): boolean =>
  syncOf(p, context.album, context.checked) === "blocked" || issuesOf(p, context).length > 0;
