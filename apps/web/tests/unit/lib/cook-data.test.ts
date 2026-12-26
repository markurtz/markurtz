// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The dock's copy of a recipe: its steps, amounts, swaps and grams in a cup; and of a project's
// guide: its materials, and each step's photo and tools.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { recipes } from "../../../src/lib/content";
import { readGuide } from "../../../src/lib/content/guides";
import { readCollections } from "../../../src/lib/content/files";
import { cookRecipe, guideCook } from "../../../src/lib/cook-data";
import { gearIndex } from "../../../src/lib/toolkit";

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
    // A weight is found whatever the case or spaces of its name, and kept under the step's name.
    const cased = {
      ...r,
      ingredients: [
        { ...base.ingredients[0], name: "Flour" },
        { ...base.ingredients[0], name: "Sea Salt" },
      ],
      swaps: {},
      weights: { " flour ": 125 },
    } as typeof base;
    expect(cookRecipe(cased, { "sea salt": 290 }).weights).toEqual({ Flour: 125, "Sea Salt": 290 });
  });
});

describe("guideCook", { tags: ["sanity"] }, () => {
  test("carries a guide's materials, its steps with their photos and tools, and no swaps", () => {
    const g = readGuide(
      "x",
      readFileSync("tests/fixtures/guides/couches/guide.cook", "utf8"),
      undefined,
      gearIndex(readCollections().toolkit),
      undefined,
    );
    const photo = { src: "a.webp", width: 2, height: 1, alt: "A." };
    const c = guideCook(
      "couches",
      "Couches",
      g,
      (n) => (n === 1 ? photo : undefined),
      (name) => (name === "Ryobi drills" ? "toolkit/#drills" : undefined),
    );
    expect([c.slug, c.title, c.kind]).toEqual(["lab/projects/couches", "Couches", "guide"]);
    expect(c.weights).toEqual({});
    expect(c.swaps).toEqual([[], [], [], []]);
    expect(c.ingredients.map((i) => i.name)).toEqual([
      "2x4 boards",
      "wood glue",
      "screws",
      "corner brackets",
    ]);
    expect(c.steps.map((st) => [st.n, st.photo, st.tools])).toEqual([
      [1, photo, [{ name: "Ryobi table saw", href: undefined }]],
      [2, undefined, [{ name: "Ryobi sanders", href: undefined }]],
      [3, undefined, undefined],
      [4, undefined, [{ name: "Ryobi drills", href: "toolkit/#drills" }]],
    ]);
    expect(c.steps[2]?.parts.find((p) => p.kind === "timer")).toEqual({
      kind: "timer",
      amount: { from: 30, unit: "minutes", fixed: true },
    });
  });
});
