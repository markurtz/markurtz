// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the panel's frame shows, in one place.
 *
 * @module
 */

import type { Row } from "../document.ts";

export const WORDS = {
  name: "Site manager",
  back: "Back",
  search: "Search",
  searchLabel: "Go to a page",
  searchNone: "No page matches.",
  wide: "Wide",
  close: "Close",
  resize: "Panel width",
  rows: "What can change on this page",
  nothing: "Nothing on this page can be edited here.",
  loading: "Reading the page…",
  saving: "Saving…",
  saved: "Saved",
  failed: "Couldn't save",
  clash:
    "The file changed outside the Site manager. Your words are kept here; type again to save them over it.",
  unread: "Couldn't read this page",
  title: "Title",
  summary: "Summary",
  summaryHelp: "One line: under the title, on its card, in search results and link previews.",
  noFields: "This part is edited in a later version of the panel.",
} as const;

/** A row's name, by what it is. */
export const KIND_WORDS: Readonly<Record<Row["kind"], string>> = {
  details: "Details",
  facts: "Facts",
  pictures: "Pictures",
  section: "Section",
  text: "Text",
  note: "Note",
  media: "Pictures",
  place: "Place",
  cards: "Cards",
  gear: "Gear",
  cook: "Recipe",
};

/** How a row reads in the page's list: its kind, then what it says or how many. */
export const rowWords = (row: Row): { name: string; detail: string } => {
  const name = KIND_WORDS[row.kind];
  if (row.kind === "cook") return { name: row.text === "guide" ? "Guide" : name, detail: "" };
  if (row.count !== undefined) return { name, detail: row.count === 1 ? "1" : String(row.count) };
  return { name, detail: row.text };
};
