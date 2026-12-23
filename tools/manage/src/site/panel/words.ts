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
  menu: "Menu",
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
  checkFails: "Check fails",
  checks: "Checks on this part",
} as const;

/** A row's name, by what it is. */
export const KIND_WORDS: Readonly<Record<Row["kind"], string>> = {
  details: "Details",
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

/** The words of Checks, Changes, Publish, Needs you, History and Activity. */
export const LIVE_WORDS = {
  changes: "Changes",
  publish: "Publish",
  needs: "Needs you",
  history: "History",
  activity: "Activity",
  reading: "Reading…",
  unreadable: "Couldn't read it",
  none: "Nothing differs from what's live.",
  failing: (n: number): string => (n === 1 ? "1 check fails" : `${n} checks fail`),
  failingWait: "Publish waits until these pass.",
  held: "Held marks",
  clashes: "Changed on main too",
  clashesWait:
    "Main changed these since this checkout last took it. Bring main in (git pull), then Publish.",
  unmerged: (why: string): string => `It won't merge itself: ${why}. Merge it on GitHub.`,
  heldWarn: "These go live as they are. They don't stop Publish.",
  settings: "Settings",
  undo: "Undo",
  undoOf: (what: string, where: string): string => `Undo ${what} on ${where}`,
  undoAll: "Undo all",
  undoAllAsk: "Put every page back as it is live? This can't be undone here.",
  keep: "Keep my changes",
  moved: "A file changed since it was read. Here it is as it is now.",
  added: "added",
  changed: "changed",
  removed: "removed",
  rowsMoved: (r: { added: number; changed: number; removed: number }): string =>
    [
      r.added ? `${r.added} added` : "",
      r.changed ? `${r.changed} changed` : "",
      r.removed ? `${r.removed} removed` : "",
    ]
      .filter(Boolean)
      .join(", "),
  goLive: (n: number): string => (n === 1 ? "Publish 1 page" : `Publish ${n} pages`),
  goLiveSettings: "Publish",
  pagesGo: "These go live:",
  staged: (n: number): string =>
    n === 1 ? "1 staged picture uploads first." : `${n} staged pictures upload first.`,
  steps:
    "Publish uploads the staged pictures, then opens a pull request of the content files alone, which merges itself once its checks pass.",
  running: "Publishing…",
  failedRun: "Publish stopped",
  tryAgain: "Try again",
  opened: (n: number): string => `Pull request #${n} opened`,
  addedTo: (n: number): string => `Added to pull request #${n}`,
  lost: (pages: readonly string[]): string =>
    `Staged copies no record names now were dropped, from ${pages.join(", ")}.`,
  checking: (passed: number, running: number): string =>
    `Checks: ${passed} passed, ${running} still running`,
  checksFailed: (names: readonly string[]): string =>
    `These checks failed: ${names.join(", ")}. Fix it, then Publish again.`,
  merging: "Merged. Waiting for the deploy…",
  live: "Live",
  closed: "The pull request was closed without merging.",
  done: "Done",
  noNeeds: "Nothing needs you.",
  needKinds: { failed: "Check fails", held: "Held mark", draft: "Draft picture" },
  noHistory: "Nothing has happened to this page yet.",
  noActivity: "Nothing has happened yet.",
  happened: {
    save: "Saved",
    sync: "Synced",
    commit: "Committed",
    publish: "Published",
  },
} as const;
