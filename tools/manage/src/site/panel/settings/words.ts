// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word Settings shows, in one place.
 *
 * @module
 */

export const SETTINGS_WORDS = {
  name: "Settings",
  loading: "Reading the settings…",
  labels: "Labels",
  labelsHelp:
    "The only values pages may use, by list. Renaming one changes every page and filter that uses it; renaming it to one already in the list merges the two.",
  weights: "Weights",
  more: "More settings",
  weightsHelp: "Grams in one US cup, for the metric switch on recipe pages.",
  weightThere: (name: string, grams: number): string =>
    `${name} is already here, at ${grams} g: take it out first to change it.`,
  ingredient: "Ingredient",
  grams: "Grams in a cup",
  rename: "Rename",
  save: "Save",
  cancel: "Cancel",
  remove: "Remove",
  add: "Add",
  newLabel: "New label",
  newIngredient: "New ingredient",
  inUse: "Still on a page: rename or merge it instead.",
  gramsNeeded: "Give the grams in one cup, such as 120.",
  nameNeeded: "Give the ingredient's name.",
  clash: "site.yaml changed outside the Site manager. It's shown as it is now; try again.",
} as const;

/** "3 pages", "1 page", "No pages". */
export const pagesWords = (n: number): string =>
  n === 0 ? "No pages" : n === 1 ? "1 page" : `${n} pages`;

/** What a rename did. */
export const renamedWords = (from: string, to: string, merged: boolean, pages: number): string =>
  `${merged ? "Merged" : "Renamed"} ${from} ${merged ? "into" : "to"} ${to}${pages ? `, on ${pagesWords(pages).toLowerCase()}` : ""}.`;

/** A list's name as Settings shows it: `software.kind` reads "Software kind". */
export const listName = (list: string): string => {
  const words = list.replace(/\./g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The names of a value's own controls. */
export const valueControl = (action: string, value: string): string => `${action}: ${value}`;
