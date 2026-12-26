// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A recipe or a project's guide as its page hands it to the dock, for the dock's tests in Node and
// in a browser. It imports types only, so Playwright can load it too.
import type { CookRecipe } from "../../src/lib/cook-data";

/** A recipe for the dock: nothing in it but its name, plus what the test gives. */
export const buildCookRecipe = (overrides: Partial<CookRecipe> = {}): CookRecipe => ({
  slug: "cake",
  title: "Cake",
  weights: {},
  swaps: [],
  ingredients: [],
  steps: [],
  ...overrides,
});

/** A cake: three ingredients, one of them with a swap, and one step. */
export const RECIPE: CookRecipe = buildCookRecipe({
  slug: "cake",
  title: "Cake",
  weights: { flour: 120 },
  swaps: [[], [{ use: "honey", ratio: 0.75 }]],
  ingredients: [
    { name: "flour", amount: { from: 2, unit: "cup" } },
    { name: "sugar", amount: { from: 1, unit: "cup" } },
    { name: "salt", words: "a pinch" },
  ],
  steps: [{ n: 1, parts: [{ kind: "text", text: "Mix." }], uses: [0, 1, 2] }],
});

/** A recipe with every kind of step part: words, ingredients, a tool and a timer. */
export const BEANS: CookRecipe = buildCookRecipe({
  slug: "beans",
  title: "Beans",
  weights: {},
  swaps: [[], [{ use: "shallot", ratio: 1 }], [], []],
  ingredients: [
    { name: "butter", amount: { from: 2, unit: "tbsp" } },
    { name: "garlic", amount: { from: 2, unit: "cloves" } },
    { name: "salt", words: "a pinch" },
    { name: "water" },
  ],
  steps: [
    {
      n: 1,
      parts: [
        { kind: "text", text: "Heat " },
        { kind: "ingredient", index: 0 },
        { kind: "text", text: " in a " },
        { kind: "tool", name: "pan" },
        { kind: "text", text: " at 350°F." },
      ],
      uses: [0],
    },
    {
      n: 2,
      parts: [
        { kind: "text", text: "Add " },
        { kind: "ingredient", index: 1 },
        { kind: "text", text: " and " },
        { kind: "ingredient", index: 2 },
        { kind: "text", text: " for " },
        { kind: "timer", amount: { from: 1, to: 2, unit: "minutes" } },
      ],
      uses: [1, 2, 3],
    },
    { n: 3, parts: [{ kind: "text", text: "Serve." }], uses: [] },
  ],
});

/** A recipe whose steps are still to be written. */
export const BARE: CookRecipe = buildCookRecipe({
  slug: "bare",
  title: "Bare",
  weights: {},
  swaps: [],
  ingredients: [],
  steps: [],
});
