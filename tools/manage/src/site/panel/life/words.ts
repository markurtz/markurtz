// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the panel's life parts show: Draft, Used by, + New, Duplicate, Rename and Delete.
 *
 * @module
 */

import type { FolderFacts } from "../../../catalog/new.ts";
import type { PictureUse, Use } from "./api.ts";

/** A count with its noun: `1 picture`, `12 pictures`. */
const counted = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** A day as this machine says it, from `YYYY-MM-DD…`. */
const dayOf = (at: string): string => {
  const day = new Date(`${at.slice(0, 10)}T00:00:00Z`);
  // A date that is none is shown as written: a formatter throws on it.
  return Number.isNaN(day.getTime())
    ? at
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(day);
};

/** The days a folder's pictures were taken over: one day, or its first to its last. */
const dayRange = (first: string, last: string | undefined): string =>
  !last || last.slice(0, 10) === first.slice(0, 10)
    ? dayOf(first)
    : `${dayOf(first)} to ${dayOf(last)}`;

export const LIFE = {
  draft: "Draft",
  draftHelp:
    "Left out of the live site: its lists, the home page, feeds, search and the sitemap. The preview on this Mac still shows it.",
  draftMark: "Draft: not on the live site",
  usedBy: "Used by",
  usedByNone: "No other page points here.",
  usedIn: "Used in",
  notUsed: "Not used on the site yet.",
  page: "This page",
  duplicate: "Duplicate",
  duplicateHelp: "A draft copy of this page, with its words and without its pictures.",
  duplicateTitle: "The copy's title",
  duplicateGo: "Make the copy",
  rename: "Rename",
  renameHelp: "The last part of its address. Every page that points here is changed with it.",
  slug: "Page address",
  renameCheck: "See what changes",
  renameGo: (slug: string): string => `Rename to ${slug}`,
  renameNone: "No other page points here: only its address changes.",
  renameTo: "New address",
  renameFixed: (why: string): string => `It can't be renamed: ${why}.`,
  delete: "Delete",
  deleteHelp:
    "Shows what goes first. Nothing changes until you confirm. The page goes to the trash, and Activity can put it back.",
  deleteCheck: "See what goes",
  deleteFiles: "Files deleted with it:",
  deleteHosted: (n: number): string =>
    n === 1
      ? "1 file on the media host leaves by the 30-day clean-up."
      : `${n} files on the media host leave by the 30-day clean-up.`,
  deleteNone: "No other page points here.",
  deleteGo: (title: string): string => `Delete ${title}`,
  changes: "What changes",
  cancel: "Cancel",
  working: "Working…",
  changed: "A file changed since this was shown. Here is what it changes now.",
  failed: "Couldn't do it",
  makeNew: (one: string): string => `New ${one}`,
  newAny: "New page",
  newHelp: "Starts as a draft. Fill in the rest on its page.",
  newTitle: "Title",
  newDate: "Date",
  pickFolder: "Choose the trip's folder…",
  pickAgain: "Choose another folder…",
  readingFolder: "Reading the folder…",
  foundIn: (f: FolderFacts): string =>
    [
      [
        f.files - f.videos ? counted(f.files - f.videos, "picture") : "",
        f.videos ? counted(f.videos, "video") : "",
      ]
        .filter(Boolean)
        .join(" and ") || "No pictures found",
      f.first ? dayRange(f.first, f.last) : "",
      f.cameras.join(", "),
      f.towns.map((t) => t.town).join(", "),
    ]
      .filter(Boolean)
      .join(" · "),
  newSlug: "Page address",
  newSlugHelp: "Left empty, it is made from the title.",
  newGo: "Make the draft",
  choose: "Choose…",
  searchNew: (words: string): string => `Make a new page called “${words}”`,
  copyRow: "Duplicate",
  copySection: "Copies this section and every row under it, after it.",
  copyBlock: "Copies this row, after it.",
} as const;

/** One entry of a kind, in a sentence: "recipe", "paper or patent". */
export const ONE: Readonly<Record<string, string>> = {
  experience: "role or school",
  software: "software project",
  research: "paper or patent",
  talk: "talk",
  project: "Lab project",
  recipe: "recipe",
  experiment: "experiment",
  album: "album",
  post: "post",
  external: "post elsewhere",
};

/** A fact's name at New, by its key. */
const KEY_WORDS: Readonly<Record<string, string>> = {
  summary: "Summary",
  kind: "Kind",
  role: "Role",
  status: "Status",
  org: "Organization",
  repo: "Repository (owner/name)",
  authors: "Authors",
  venue: "Venue",
  tags: "Tags",
  titles: "Title held",
  course: "Course",
  type: "Type",
  section: "Section",
  sub: "Subsection",
  source: "Published at",
  url: "Web address",
  question: "Question",
  setup: "Setup",
  region: "Region",
  place: "Place",
  camera: "Camera",
  editor: "Editor",
};

/** A fact's name, as + New asks it. */
export const keyWords = (key: string): string =>
  KEY_WORDS[key] ?? `${key.charAt(0).toUpperCase()}${key.slice(1)}`;

/** How a place uses the page, in a line. */
export const usedWords = (use: Use): string => {
  switch (use.form) {
    case "card":
      return `Card in ${use.where}`;
    case "list":
      return `Listed in ${use.where}`;
    case "cook":
      return "Used in its recipe";
    default:
      return `Link in ${use.where}`;
  }
};

/** Where a picture shows, in a line: Home's cover is the portrait Home and About show. */
export const pictureUseWords = (use: PictureUse): string => {
  switch (use.as) {
    case "cover":
      return use.address === "/" ? "Portrait on Home and About" : `Cover of ${use.title}`;
    case "card":
      return `Card picture for ${use.title}`;
    default:
      return use.where ? `In ${use.where} on ${use.title}` : `In the body of ${use.title}`;
  }
};
