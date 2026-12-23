// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the facts form, Toolkit, the recipe editor and Settings show, in one place.
 *
 * @module
 */

export const FIELD_WORDS = {
  facts: "Facts",
  none: "None",
  needed: "Needed",
  optional: "Optional",
  add: "Add",
  remove: "Remove",
  up: "Move up",
  down: "Move down",
  addLine: "Add a line",
  addPage: "Add a page",
  findPage: "Find a page by title",
  noPage: "No page matches.",
  addLink: "Add a link",
  linkLabel: "Label",
  linkTo: "Web address or file number",
  addTitle: "Add a title",
  titleWords: "Title",
  titleWhen: "When, if more than one",
  addRow: "Add a row",
  cell: "Cell",
  on: "On",
  noFields: "This page has no facts to edit.",
  refused: "Not saved:",
  loading: "Reading the settings…",
} as const;

/** "Add Build", "Remove Build". */
export const addOne = (name: string): string => `Add ${name.toLowerCase()}`;
export const removeOne = (name: string): string => `Remove ${name.toLowerCase()}`;

/** "Line 2 of What I did", for a list's own controls. */
export const itemName = (list: string, n: number): string => `${list}, line ${n + 1}`;

/** A required field left empty. */
export const neededWords = (label: string): string => `${label} is needed.`;
