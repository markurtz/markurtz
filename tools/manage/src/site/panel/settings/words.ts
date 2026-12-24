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
  index: "On this page",
  pictures: "Pictures",
  labels: "Site labels",
  recipes: "Recipes",
  labelsHelp:
    "The only values pages may use, by list. Renaming one changes every page and filter that uses it; renaming it to one already in the list merges the two.",
  weights: "Weights",
  weightsHelp: "Grams in one US cup, for the metric switch on recipe pages.",
  ingredient: "Ingredient",
  grams: "Grams in a cup",
  gramsShort: "Grams",
  rename: "Rename",
  save: "Save",
  cancel: "Cancel",
  remove: "Remove",
  add: "Add",
  newLabel: "New label",
  newIngredient: "New ingredient",
  inUse: "Still on a page: rename or merge it instead.",
  gramsNeeded: "Give the grams in one cup as a number above 0, such as 120.",
  nameNeeded: "Give the ingredient's name.",
  clash: "site.yaml changed outside the Site manager. It's shown as it is now; try again.",
} as const;

/** "3 pages", "1 page", "No pages". */
export const pagesWords = (n: number): string =>
  n === 0 ? "No pages" : n === 1 ? "1 page" : `${n} pages`;

/** What a rename did. */
export const renamedWords = (from: string, to: string, merged: boolean, pages: number): string =>
  `${merged ? "Merged" : "Renamed"} ${from} ${merged ? "into" : "to"} ${to}${pages ? `, on ${pagesWords(pages).toLowerCase()}` : ""}.`;

/** "milk is here already: remove it first to give it other grams." */
export const weighedWords = (ingredient: string): string =>
  `${ingredient} is here already: remove it first to give it other grams.`;

/** The first letter in upper case. */
const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * A list's name as Settings shows it: its page kind and the form field that takes it, as
 * `software.lang` reads "Software: Languages"; a list no form takes reads as its key in words,
 * `software.kind` as "Software kind".
 */
export const listName = (list: string, field?: string): string => {
  if (!field) return capital(list.replace(/\./g, " "));
  const dot = list.indexOf(".");
  return dot < 0 ? field : `${capital(list.slice(0, dot))}: ${field}`;
};

/** The names of a value's own controls. */
export const valueControl = (action: string, value: string): string => `${action}: ${value}`;
