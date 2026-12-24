// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word a list page's list, its table and an entry's screen show, in one place.
 *
 * @module
 */

export const ENTRY = {
  // An entry's screen.
  preview: "Its card",
  card: "Card",
  title: "Title",
  summary: "Summary",
  summaryTip: "One line, on its card",
  pinned: "Pinned",
  pinnedTip: "Pinned entries list first",
  details: "Details",
  files: "Files",
  settings: "Page settings",
  span: (from: string, to: string): string => `${from} to ${to}`,
  // A list page's list.
  listTools: "List tools",
  search: "Search",
  filter: "Filter",
  everything: "Everything",
  sort: "Sort",
  sorts: { site: "Pinned, then newest", newest: "Newest", oldest: "Oldest", title: "A to Z" },
  listSettings: "List settings",
  new: "New",
  count: (n: number): string => (n === 1 ? "1 entry" : `${n} entries`),
  shown: (n: number, all: number): string => `${n} of ${all}`,
  draft: "Draft",
  /** How an entry stands, as Needs you judges it. */
  states: { "no pictures": "No pictures", "to check": "To check", ready: "Ready" },
  stateFilter: "How it stands",
  pictures: (n: number): string => (n === 1 ? "1 picture" : `${n} pictures`),
  // Its table.
  tableTitle: "Title",
  tableYears: "Year",
  tablePictures: "Pictures",
  tableState: "State",
  /** A column's name where its field's label reads as a sentence in the form. */
  columns: { eventKind: "Event" } as Readonly<Record<string, string>>,
} as const;

/** Every word the cards screen shows. */
export const CARDS = {
  which: "Which cards",
  byHand: "By hand",
  byRule: "By rule",
  sort: "Priority, then newest",
  sortTip: "Cards show in this order, the site's own; nothing is ordered by hand",
  kind: "Kind",
  picked: "picked",
  find: "Find",
  lastOne: "A row keeps one card at least",
  would: "What it would show",
  chooseRule: "Show by rule",
  chooseHand: "Pick these by hand",
  keepsRule: "The rule stays until you press the button.",
  rowHolds: "Home shows 3 cards to a row; a fourth starts a second row.",
} as const;

/** What a run by rule would show in place of the picks. */
export const ruleWould = (noun: string, n: number): string =>
  `The ${n} newest ${noun}, highest priority first`;

/** That a run's picks stay until the rule is chosen. */
export const keepsPicks = (n: number): string =>
  `Your ${n === 1 ? "pick stays" : `${n} picks stay`} until you press the button.`;
