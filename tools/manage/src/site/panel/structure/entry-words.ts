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
  // Its table.
  tableTitle: "Title",
  tableYears: "Year",
} as const;
