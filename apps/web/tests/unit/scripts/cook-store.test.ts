// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What the dock keeps in this browser: a recipe's saved choices, the recipes in the dock with
// their copies, steps and timers, and a store that is broken, full or refuses.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { BEANS, RECIPE } from "../../helpers/cook";

type Store = typeof import("../../../src/scripts/cook-store");
let addToDock: Store["addToDock"];
let choicesOf: Store["choicesOf"];
let clearDock: Store["clearDock"];
let dockRecipes: Store["dockRecipes"];
let readSet: Store["readSet"];
let readTimers: Store["readTimers"];
let removeFromDock: Store["removeFromDock"];

// A fresh copy of the script, as each page load has, which keeps nothing from the visit before.
beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  ({ addToDock, choicesOf, clearDock, dockRecipes, readSet, readTimers, removeFromDock } =
    await import("../../../src/scripts/cook-store"));
});

afterEach(() => {
  vi.restoreAllMocks();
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
    localStorage.setItem("recipe.cake", JSON.stringify({ scale: -1, swaps: "none" }));
    expect(choicesOf("cake")).toEqual({ scale: 1, system: "us", swaps: {} });
    localStorage.setItem("recipe.cake", JSON.stringify([2, "metric"]));
    expect(choicesOf("cake")).toEqual({ scale: 1, system: "us", swaps: {} });
    localStorage.setItem("recipe.cake", JSON.stringify({ swaps: [0] }));
    expect(choicesOf("cake").swaps).toEqual({});
    localStorage.setItem("recipe.cake", JSON.stringify({ swaps: { 0: "x", 1: 1.5, 2: 0 } }));
    expect(choicesOf("cake").swaps).toEqual({ 2: 0 });
  });
});

describe("what the dock keeps", { tags: ["sanity"] }, () => {
  test("a recipe goes in once, last, with its copy; a slug without one is left out", () => {
    addToDock(RECIPE);
    addToDock(BEANS);
    addToDock(RECIPE);
    expect(readSet()).toEqual(["cake", "beans"]);
    localStorage.setItem("cook.set", JSON.stringify(["cake", "gone", "beans"]));
    expect(dockRecipes().map((r) => r.slug)).toEqual(["cake", "beans"]);
  });

  test("a kept copy that is broken or from an older shape is left out, and the rest stay", () => {
    addToDock(RECIPE);
    addToDock(BEANS);
    const kept = JSON.parse(localStorage.getItem("cook.recipes") ?? "{}") as Record<
      string,
      unknown
    >;
    localStorage.setItem(
      "cook.recipes",
      JSON.stringify({
        ...kept,
        cake: { ...RECIPE, ingredients: undefined, steps: undefined },
        old: null,
      }),
    );
    expect(dockRecipes().map((r) => r.slug)).toEqual(["beans"]);
    localStorage.setItem("cook.recipes", JSON.stringify([BEANS]));
    expect(dockRecipes()).toEqual([]);
  });

  test("taking one out takes its step and timers too; Clear empties it all", () => {
    addToDock(RECIPE);
    addToDock(BEANS);
    localStorage.setItem("cook.at", JSON.stringify({ cake: 1, beans: 2 }));
    localStorage.setItem(
      "cook.timers",
      JSON.stringify({
        "cake-t0": { what: "a", end: 1 },
        "cake-tacos-t0": { what: "c", end: 3 },
        "beans-t0": { what: "b", end: 2 },
      }),
    );
    removeFromDock("cake");
    expect(readSet()).toEqual(["beans"]);
    // Another recipe whose slug starts the same keeps its timers.
    expect(Object.keys(readTimers())).toEqual(["cake-tacos-t0", "beans-t0"]);
    removeFromDock("cake-tacos");
    expect(Object.keys(JSON.parse(localStorage.getItem("cook.recipes") ?? "{}"))).toEqual([
      "beans",
    ]);
    expect(JSON.parse(localStorage.getItem("cook.at") ?? "{}")).toEqual({ beans: 2 });
    expect(Object.keys(readTimers())).toEqual(["beans-t0"]);
    clearDock();
    expect(dockRecipes()).toEqual([]);
    expect(readTimers()).toEqual({});
  });

  test("a broken store reads as empty, and only well-formed timers count", () => {
    localStorage.setItem("cook.set", '{"cake":true}');
    expect(readSet()).toEqual([]);
    localStorage.setItem("cook.set", '["cake", 2, null]');
    expect(readSet()).toEqual(["cake"]);
    localStorage.setItem("cook.recipes", "[]");
    expect(dockRecipes()).toEqual([]);
    localStorage.setItem(
      "cook.timers",
      JSON.stringify({ a: { what: "x", end: 5 }, b: null, c: { what: 1, end: 2 }, d: "x" }),
    );
    expect(readTimers()).toEqual({ a: { what: "x", end: 5 } });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readSet()).toEqual([]);
  });

  test("a store that refuses to save leaves the dock working until the page is left", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => addToDock(RECIPE)).not.toThrow();
    expect(readSet()).toEqual([RECIPE.slug]);
    expect(localStorage.getItem("cook.set")).toBeNull();
  });

  test("a store that fills up keeps what it already saved, beside what it couldn't", () => {
    addToDock(BEANS);
    localStorage.setItem("cook.timers", JSON.stringify({ "beans-t0": { what: "Beans", end: 5 } }));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    addToDock(RECIPE);
    expect(dockRecipes().map((r) => r.slug)).toEqual(["beans", "cake"]);
    expect(readTimers()).toEqual({ "beans-t0": { what: "Beans", end: 5 } });
    // Once it saves again, the store is read as before.
    vi.mocked(Storage.prototype.setItem).mockRestore();
    removeFromDock("cake");
    localStorage.setItem("cook.set", JSON.stringify(["beans"]));
    expect(readSet()).toEqual(["beans"]);
  });

  test("a store that refuses to read leaves the dock working until the page is left", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    addToDock(RECIPE);
    expect(readSet()).toEqual([RECIPE.slug]);
  });
});
