// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Cooking: timer arithmetic, a recipe's saved choices, amounts with those choices applied, the
// merged shopping list, and the Add to cook buttons with their tray.
import { beforeEach, describe, expect, test } from "vitest";
import {
  SET_KEY,
  choicesOf,
  clock,
  ingredientAs,
  initCookSet,
  readSet,
  shoppingList,
  timerMs,
  type CookRecipe,
} from "../../../src/scripts/cook";

const RECIPE: CookRecipe = {
  slug: "cake",
  title: "Cake",
  href: "../cake/",
  weights: { flour: 120 },
  swaps: [[], [{ use: "honey", ratio: 0.75 }]],
  ingredients: [
    { name: "flour", amount: { from: 2, unit: "cup" } },
    { name: "sugar", amount: { from: 1, unit: "cup" } },
    { name: "salt", words: "a pinch" },
  ],
  steps: [{ n: 1, parts: [{ kind: "text", text: "Mix." }], uses: [0, 1, 2] }],
};

beforeEach(() => {
  localStorage.clear();
});

describe("timers", { tags: ["sanity"] }, () => {
  test("a timer's length comes from the end of its range, in its unit", () => {
    expect(timerMs({ from: 10, unit: "minutes" })).toBe(600_000);
    expect(timerMs({ from: 1, to: 2, unit: "hours" })).toBe(7_200_000);
    expect(timerMs({ from: 30, unit: "sec" })).toBe(30_000);
  });

  test("time left reads as a clock, with hours past an hour", () => {
    expect(clock(65_000)).toBe("1:05");
    expect(clock(3_725_000)).toBe("1:02:05");
    expect(clock(400)).toBe("0:01");
  });
});

describe("a recipe's saved choices", { tags: ["sanity"] }, () => {
  test("come from its page's key, and fall back to 1×, US units and no swaps", () => {
    expect(choicesOf("cake")).toEqual({ scale: 1, system: "us", swaps: {} });
    localStorage.setItem(
      "recipe.cake",
      JSON.stringify({ scale: 2, system: "metric", swaps: { 1: 0 } }),
    );
    expect(choicesOf("cake")).toEqual({ scale: 2, system: "metric", swaps: { 1: 0 } });
    localStorage.setItem("recipe.cake", "{not json");
    expect(choicesOf("cake").scale).toBe(1);
  });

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
    ]);
    expect(list).toEqual([
      { name: "Flour", amount: "1 ½ cups + 100 g", recipes: ["A", "B"] },
      { name: "butter", amount: "1.1 kg", recipes: ["A", "B"] },
      { name: "salt", amount: "a pinch", recipes: ["A"] },
    ]);
  });
});

describe("Add to cook and the tray", { tags: ["sanity"] }, () => {
  test("a button puts its recipe in the set and the tray lists it; the tray takes it out again", () => {
    document.body.innerHTML = `
      <button data-ck-add="cake" aria-pressed="false" hidden>Add</button>
      <aside data-ck-tray data-recipes='{"cake":["Cake","../cake/"]}' hidden>
        <span data-ck-count></span><ul data-ck-tray-list></ul><button data-ck-clear>Clear</button>
      </aside>`;
    initCookSet();
    const add = document.querySelector<HTMLButtonElement>("[data-ck-add]");
    const tray = document.querySelector<HTMLElement>("[data-ck-tray]");
    expect(add?.hidden).toBe(false);
    expect(tray?.hidden).toBe(true);
    add?.click();
    expect(readSet()).toEqual(["cake"]);
    expect(localStorage.getItem(SET_KEY)).toBe('["cake"]');
    expect(add?.getAttribute("aria-pressed")).toBe("true");
    expect(tray?.hidden).toBe(false);
    expect(tray?.querySelector("a")?.textContent).toBe("Cake");
    tray?.querySelector<HTMLButtonElement>("[data-ck-drop]")?.click();
    expect(readSet()).toEqual([]);
    expect(tray?.hidden).toBe(true);
    expect(add?.getAttribute("aria-pressed")).toBe("false");
  });
});
