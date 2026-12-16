// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dock's copy of a recipe: its steps, amounts, swaps and grams in a cup.
import { describe, expect, test } from "vitest";
import { recipes } from "../../../src/lib/content";
import { cookRecipe } from "../../../src/lib/cook-data";

describe("cookRecipe", { tags: ["sanity"] }, () => {
  test("carries the steps in order, with timers as amounts alone", () => {
    const r = recipes.find((x) => x.slug === "garlic-green-beans");
    expect(r).toBeDefined();
    if (!r) return;
    const c = cookRecipe(r, {});
    expect(c.slug).toBe(r.slug);
    expect(c.steps.map((s) => s.n)).toEqual([1, 2, 3]);
    expect(c.steps[1]?.parts.find((p) => p.kind === "timer")).toMatchObject({
      kind: "timer",
      amount: { from: 4, unit: "minutes" },
    });
    expect(c.ingredients[0]).toMatchObject({ name: "olive oil" });
  });

  test("takes a recipe's own grams first, then the shared table, for swaps too", () => {
    const base = recipes[0];
    expect(base).toBeDefined();
    if (!base) return;
    const r = {
      ...base,
      ingredients: [
        { ...base.ingredients[0], name: "flour" },
        { ...base.ingredients[0], name: "salt" },
      ],
      swaps: { flour: [{ use: "rye", ratio: 1, unit: "cup", note: "denser" }] },
      weights: { flour: 125 },
    } as typeof base;
    const c = cookRecipe(r, { flour: 120, rye: 100 });
    expect(c.weights).toEqual({ flour: 125, rye: 100 });
    expect(c.swaps).toEqual([[{ use: "rye", ratio: 1, unit: "cup", note: "denser" }], []]);
  });
});
