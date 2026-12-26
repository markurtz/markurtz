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
