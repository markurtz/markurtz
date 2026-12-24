// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the recipe and guide editor shows, in one place.
 *
 * @module
 */

export const COOK_WORDS = {
  recipe: "Recipe in Cooklang",
  guide: "Guide in Cooklang",
  help: "@ingredient{amount%unit}, #cookware{}, ~{time%minutes}. A line starting with > is a tip.",
  loading: "Reading the recipe…",
  clash:
    "The file changed outside the Site manager. Your words are kept here; type again to save them over it.",
  unweighed: "Can't weigh in metric",
  unweighedHelp:
    "Measured in cups with no grams for a cup, so the metric switch shows milliliters. Add its grams in one US cup.",
  grams: "Grams",
  gramsOf: (name: string): string => `Grams in a cup of ${name}`,
  gramsNeeded: "Give the grams in one cup, such as 120.",
  addWeight: "Add weight",
  import: "Import a recipe",
  paste: "Paste a recipe",
  pasteHelp: "From notes or a web page: its ingredients and steps, with or without headings.",
  preview: "As Cooklang",
  use: "Use this",
  replace: "Replace the recipe with this",
  cancel: "Cancel",
  // The recipe's card on the first screen.
  empty: "Empty",
  counts: (ingredients: number, steps: number): string =>
    `${ingredients} ${ingredients === 1 ? "ingredient" : "ingredients"} · ${steps} ${steps === 1 ? "step" : "steps"}`,
  drawsFrom: "The page's ingredients and steps come from this text",
} as const;
