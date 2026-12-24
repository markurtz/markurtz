// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the panel's life parts show: Draft, Used by, + New, Duplicate, Rename and Delete.
 *
 * @module
 */

import type { PictureUse, Use } from "./api.ts";

export const LIFE = {
  draft: "Draft",
  draftHelp:
    "Left out of the built site: its lists, the home page, feeds, search and the sitemap. The dev site still shows it.",
  draftMark: "Draft: not on the built site",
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
  slug: "Slug",
  renameCheck: "See what changes",
  renameGo: (slug: string): string => `Rename to ${slug}`,
  renameNone: "No other page points here: only its address changes.",
  renameTo: "New address",
  renameFixed: (why: string): string => `It can't be renamed: ${why}.`,
  delete: "Delete",
  deleteHelp: "Shows what goes first. Nothing changes until you confirm.",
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
  newHelp: "Made as a draft from what this asks. Fill in the rest on its page.",
  newTitle: "Title",
  newSlug: "Slug",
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
  tags: "Kinds",
  titles: "Title held",
  course: "Course",
  type: "Type",
  section: "Section",
  sub: "Subsection",
  source: "Published at",
  url: "Address",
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
