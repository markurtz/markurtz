// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A recipe as the dock carries it: what src/scripts/cook.ts needs to show its steps, scale its
 * amounts and add up its shopping list on any page. A recipe's page writes it into the page; Cook
 * keeps it in the browser, so the dock still has it on the recipes list or another recipe.
 *
 * @module
 */

import type { Amount } from "./recipe-units";
import type { Recipe } from "./content";

/** A swap a recipe offers for one ingredient. */
export interface Swap {
  readonly use: string;
  readonly ratio: number;
  readonly unit?: string | undefined;
  readonly note?: string | undefined;
}

/** One ingredient as the dock carries it. */
export interface CookIngredient {
  readonly name: string;
  readonly amount?: Amount | undefined;
  readonly words?: string | undefined;
}

/** One piece of a step, as on the recipe's page. */
export type CookPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "ingredient"; readonly index: number }
  | { readonly kind: "tool"; readonly name: string }
  | { readonly kind: "timer"; readonly amount: Amount };

/** One recipe, as the dock carries it. */
export interface CookRecipe {
  readonly slug: string;
  readonly title: string;
  /** Grams in a cup, by ingredient (and by each swap's ingredient). */
  readonly weights: Readonly<Record<string, number>>;
  /** Each ingredient's swaps, by its number. */
  readonly swaps: readonly (readonly Swap[])[];
  readonly ingredients: readonly CookIngredient[];
  readonly steps: readonly {
    readonly n: number;
    readonly parts: readonly CookPart[];
    readonly uses: readonly number[];
  }[];
}

/**
 * The dock's copy of a recipe.
 *
 * @param shared Grams in a cup from the shared table, used where the recipe has none of its own.
 */
export const cookRecipe = (r: Recipe, shared: Readonly<Record<string, number>>): CookRecipe => {
  const swaps = r.ingredients.map((i) => r.swaps[i.name] ?? []);
  const names = [...r.ingredients.map((i) => i.name), ...swaps.flat().map((sw) => sw.use)];
  return {
    slug: r.slug,
    title: r.title,
    weights: Object.fromEntries(
      names.flatMap((n) => {
        const g = r.weights[n] ?? shared[n];
        return g ? [[n, g]] : [];
      }),
    ),
    swaps: swaps.map((list) =>
      list.map((sw) => ({ use: sw.use, ratio: sw.ratio, unit: sw.unit, note: sw.note })),
    ),
    ingredients: r.ingredients.map((i) => ({ name: i.name, amount: i.amount, words: i.words })),
    steps: r.sections.flatMap((sec) =>
      sec.steps.map((st) => ({
        n: st.n,
        uses: st.uses,
        parts: st.parts.map((p) => (p.kind === "timer" ? { kind: p.kind, amount: p.amount } : p)),
      })),
    ),
  };
};
