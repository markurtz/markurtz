// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// An ingredient with a recipe's choices applied (scale, units, a swap), and the one shopping list
// merged from several recipes.
import { describe, expect, test } from "vitest";
import { RECIPE, buildCookRecipe } from "../../helpers/cook";
import { ingredientAs, shoppingList } from "../../../src/scripts/cook-shopping";
import type { CookRecipe } from "../../../src/scripts/cook";

describe("an ingredient as chosen", { tags: ["sanity"] }, () => {
  test("scale, convert and swap an ingredient", () => {
    const c = { scale: 2, system: "metric" as const, swaps: { "1": 0 } };
    expect(ingredientAs(RECIPE, 0, c)).toMatchObject({
      name: "flour",
      amount: { from: 480, unit: "g" },
    });
    const honey = ingredientAs(RECIPE, 1, c);
    expect(honey.name).toBe("honey");
    expect(honey.amount?.unit).toBe("ml");
    expect(ingredientAs(RECIPE, 2, c)).toEqual({ name: "salt", words: "a pinch" });
    expect(ingredientAs(RECIPE, 9, c)).toEqual({ name: "" });
    const ranged: CookRecipe = {
      ...RECIPE,
      ingredients: [{ name: "sugar", amount: { from: 1, to: 2, unit: "cup" } }],
      swaps: [[{ use: "honey", ratio: 0.5 }]],
    };
    expect(
      ingredientAs(ranged, 0, { scale: 1, system: "us", swaps: { "0": 0 } }).amount,
    ).toMatchObject({
      from: 0.5,
      to: 1,
    });
  });

  test("a swap with its own amount scales from that amount, not the original's", () => {
    const sage = buildCookRecipe({
      ingredients: [{ name: "fresh sage", amount: { from: 12, to: 15, unit: "leaves" } }],
      swaps: [[{ use: "fresh marjoram", ratio: 1, amount: 1, unit: "tbsp" }]],
    });
    expect(ingredientAs(sage, 0, { scale: 2, system: "us", swaps: { "0": 0 } })).toEqual({
      name: "fresh marjoram",
      amount: { from: 2, to: undefined, unit: "tbsp", fixed: undefined, metric: false },
      words: undefined,
    });
  });

  test("a swap that leaves the ingredient out keeps its name, with no amount", () => {
    const plate = buildCookRecipe({
      slug: "plate",
      title: "Plate",
      ingredients: [
        { name: "bacon", amount: { from: 2, unit: "slices" } },
        { name: "eggs", amount: { from: 2, unit: "" } },
      ],
      swaps: [[{ use: "", ratio: 1, out: true }], []],
      steps: [
        {
          n: 1,
          parts: [
            { kind: "text", text: "Fry " },
            { kind: "ingredient", index: 0 },
          ],
          uses: [0, 1],
        },
      ],
    });
    const c = { scale: 2, system: "us" as const, swaps: { "0": 0 } };
    expect(ingredientAs(plate, 0, c)).toEqual({ name: "bacon", out: true });
    expect(ingredientAs(plate, 0, { ...c, swaps: {} }).amount?.from).toBe(4);
  });
});

describe("the merged shopping list", { tags: ["sanity"] }, () => {
  test("adds amounts in the same unit, joins the rest and names who uses each", () => {
    const list = shoppingList([
      { name: "Flour", amount: { from: 1, unit: "cup", metric: false }, recipe: "A" },
      { name: "flour", amount: { from: 0.5, unit: "cup", metric: false }, recipe: "B" },
      { name: "flour", amount: { from: 100, unit: "g", metric: true }, recipe: "B" },
      { name: "butter", amount: { from: 600, unit: "g", metric: true }, recipe: "A" },
      { name: "butter", amount: { from: 0.5, unit: "kg", metric: true }, recipe: "B" },
      { name: "salt", words: "a pinch", recipe: "A" },
      { name: "milk", amount: { from: 800, to: 900, unit: "ml", metric: true }, recipe: "A" },
      { name: "milk", amount: { from: 0.5, unit: "l", metric: true }, recipe: "B" },
    ]);
    expect(list).toEqual([
      { name: "Flour", amount: "1 ½ cups + 100 g", recipes: ["A", "B"] },
      { name: "butter", amount: "1.1 kg", recipes: ["A", "B"] },
      { name: "salt", amount: "a pinch", recipes: ["A"] },
      { name: "milk", amount: "1.3–1.4 l", recipes: ["A", "B"] },
    ]);
  });
});
