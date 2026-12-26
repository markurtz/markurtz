// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An ingredient as it is shown and bought (its unit system, its scale, a swap picked for it), and
 * one shopping or materials list for everything in the dock.
 *
 * @module
 */

import type { Choices } from "./cook-store";
import type { CookRecipe, Swap } from "../lib/cook-data";
import { amountText, convert, swapAmount, type Amount } from "../lib/recipe-units";

/** An ingredient's name and amount with a recipe's choices applied. */
export const ingredientAs = (
  r: CookRecipe,
  i: number,
  c: Choices,
): {
  name: string;
  amount?: (Amount & { metric: boolean }) | undefined;
  words?: string | undefined;
  /** The swap chosen leaves it out: it keeps its name, with no amount. */
  out?: true | undefined;
} => {
  const ing = r.ingredients[i];
  if (!ing) return { name: "" };
  const pick = c.swaps[String(i)] ?? -1;
  const sw: Swap | undefined = pick >= 0 ? r.swaps[i]?.[pick] : undefined;
  if (sw?.out) return { name: ing.name, out: true };
  const name = sw?.use ?? ing.name;
  const base = ing.amount;
  if (!base) return { name, words: ing.words };
  const a = sw ? swapAmount(base, sw) : base;
  if (!a) return { name, words: ing.words };
  return { name, amount: convert(a, c.scale, c.system, r.weights[name]), words: ing.words };
};

/** An ingredient's amount as words: "2 cups", "a pinch", or both. */
export const amountOf = (ing: ReturnType<typeof ingredientAs>): string =>
  [ing.amount && amountText(ing.amount, ing.amount.metric), ing.words].filter(Boolean).join(" ");

/** One line of the merged shopping list. */
interface ShopLine {
  readonly name: string;
  /** The amounts, added up where they share a unit. */
  readonly amount: string;
  /** The recipes that use it. */
  readonly recipes: readonly string[];
}

/** One shopping line while it's being added up: a running sum for each unit. */
interface Tally {
  readonly name: string;
  readonly sums: Map<string, { from: number; to: number; ranged: boolean; metric: boolean }>;
  readonly words: string[];
  readonly recipes: string[];
}

/**
 * The shopping list for several recipes: one line an ingredient, amounts in the same unit added
 * together (grams with kilograms, milliliters with liters), others joined with a plus.
 */
export const shoppingList = (
  items: readonly {
    readonly name: string;
    readonly amount?: (Amount & { metric: boolean }) | undefined;
    readonly words?: string | undefined;
    readonly recipe: string;
  }[],
): ShopLine[] => {
  const BIG: Record<string, [string, number]> = { kg: ["g", 1000], l: ["ml", 1000] };
  const lines = new Map<string, Tally>();
  for (const it of items) {
    const key = it.name.toLowerCase();
    const line: Tally = lines.get(key) ?? {
      name: it.name,
      sums: new Map(),
      words: [],
      recipes: [],
    };
    lines.set(key, line);
    if (!line.recipes.includes(it.recipe)) line.recipes.push(it.recipe);
    if (it.words) line.words.push(it.words);
    if (!it.amount) continue;
    const [unit, k] = BIG[it.amount.unit] ?? [it.amount.unit, 1];
    const sum = line.sums.get(unit) ?? { from: 0, to: 0, ranged: false, metric: it.amount.metric };
    sum.from += it.amount.from * k;
    sum.to += (it.amount.to ?? it.amount.from) * k;
    sum.ranged ||= it.amount.to !== undefined;
    line.sums.set(unit, sum);
  }
  return [...lines.values()].map((line) => ({
    name: line.name,
    recipes: line.recipes,
    amount: [
      ...[...line.sums].map(([unit, s]) => {
        const up = (unit === "g" || unit === "ml") && s.from >= 1000;
        const f = up ? 1000 : 1;
        return amountText(
          {
            from: s.from / f,
            to: s.ranged ? s.to / f : undefined,
            unit: up ? (unit === "g" ? "kg" : "l") : unit,
          },
          s.metric,
        );
      }),
      ...line.words,
    ].join(" + "),
  }));
};
