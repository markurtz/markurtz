// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Cooklang as the recipe editor reads it: the parts it colors, the cups the metric switch can't
// weigh, and a pasted recipe turned into Cooklang.
import { describe, expect, test } from "vitest";
import {
  importRecipe,
  keepFacts,
  ingredients,
  ownWeights,
  tokens,
  unweighed,
} from "../../../../../src/site/panel/cook/cooklang.ts";

const RECIPE = [
  "---",
  "servings: 4",
  "weights:",
  "  flour: 125",
  "---",
  "Mix @flour{2%cups} and @salt in a #bowl{} for ~{5%minutes}. -- quick",
  "> Tip: cold butter.",
  "@butter{1/2%cup} @flour{1%cup} @?./milk{1%c}",
].join("\n");

describe("the recipe's parts", { tags: ["smoke"] }, () => {
  test("are its facts, marks, notes and comments, and put together are the text", () => {
    const parts = tokens(RECIPE);
    expect(parts.map((t) => t.text).join("")).toBe(RECIPE);
    expect(parts.filter((t) => t.part !== "plain")).toEqual([
      { part: "facts", text: "---\nservings: 4\nweights:\n  flour: 125\n---" },
      { part: "ingredient", text: "@flour{2%cups}" },
      { part: "ingredient", text: "@salt" },
      { part: "cookware", text: "#bowl{}" },
      { part: "timer", text: "~{5%minutes}" },
      { part: "comment", text: "-- quick" },
      { part: "note", text: "> Tip: cold butter." },
      { part: "ingredient", text: "@butter{1/2%cup}" },
      { part: "ingredient", text: "@flour{1%cup}" },
      { part: "ingredient", text: "@?./milk{1%c}" },
    ]);
  });

  test("have facts only when they close, and a text that is all facts is one part", () => {
    expect(tokens("---\nopen").map((t) => t.part)).toEqual(["comment", "plain", "plain"]);
    expect(tokens("---\na: 1\n---")).toEqual([{ part: "facts", text: "---\na: 1\n---" }]);
  });

  test("give each ingredient with an amount once, and the recipe's own weights", () => {
    expect(ingredients(RECIPE)).toEqual([
      { name: "flour", amount: "2", unit: "cups" },
      { name: "butter", amount: "1/2", unit: "cup" },
      { name: "milk", amount: "1", unit: "c" },
    ]);
    expect(ownWeights(RECIPE)).toEqual({ flour: 125 });
    expect(ownWeights("---\nweights:\n  a: 1\nnext: x\n---\n")).toEqual({ a: 1 });
    expect(ownWeights("---\nservings: 2\n---\n")).toEqual({});
    expect(ownWeights("no facts")).toEqual({});
  });

  test("name the cups neither the recipe nor site.yaml weighs", () => {
    expect(unweighed(RECIPE, {}).map((i) => i.name)).toEqual(["butter", "milk"]);
    expect(unweighed(RECIPE, { butter: 227 }).map((i) => i.name)).toEqual(["milk"]);
  });

  test("a cup counts wherever the ingredient is used, not only at its first use", () => {
    const text = "Add @oil{1%tbsp}, then @oil{1%cup} and @oil{2%cups}.";
    expect(unweighed(text, {})).toEqual([{ name: "oil", amount: "1", unit: "cup" }]);
    expect(unweighed(text, { oil: 218 })).toEqual([]);
  });

  test("a weight is found whatever the case of its name, in the recipe and in site.yaml", () => {
    const text =
      "---\nweights:\n  Brown Sugar: 213\n---\nMix @brown sugar{1%cup} and @Flour{2%cups}.";
    expect(ownWeights(text)).toEqual({ "brown sugar": 213 });
    expect(unweighed(text, {}).map((i) => i.name)).toEqual(["Flour"]);
    expect(unweighed(text, { flour: 120 })).toEqual([]);
    expect(unweighed(text, { FLOUR: 120 })).toEqual([]);
  });

  test("the recipe's weights read past a blank line or a comment, and a quoted name", () => {
    const facts = [
      "---",
      "weights: # grams in a cup",
      "  flour: 120",
      "",
      "  # the rolls",
      '  "rolls, warm": 120 # a note',
      "  'baker''s sugar': 190",
      '  "a \\"b\\"": 5',
      '  "open: 3',
      "servings: 2",
      "  late: 9",
      "---",
      "",
    ].join("\n");
    expect(ownWeights(facts)).toEqual({
      flour: 120,
      "rolls, warm": 120,
      "baker's sugar": 190,
      'a "b"': 5,
      '"open': 3,
    });
  });
});

describe("a pasted recipe", { tags: ["smoke"] }, () => {
  test("with headings: servings, each step with its ingredients marked, the rest gathered first", () => {
    const pasted = [
      "Grandma's Biscuits",
      "Serves 6",
      "",
      "Ingredients:",
      "- 2 ½ cups all-purpose flour, sifted",
      "* 1 tbsp. baking powder",
      "• 1/2 cup butter (cold)",
      "1/2 cup butter",
      "3 to 4 tbsp honey",
      "1 egg",
      "of water",
      "2 cups",
      "",
      "Instructions",
      "1. Whisk the all-purpose flour and baking powder.",
      "Step 2: Cut in the butter, then more butter.",
      "3) Bake.",
    ].join("\r\n");
    expect(importRecipe(pasted)).toBe(
      [
        "---",
        "servings: 6",
        "---",
        "",
        "Gather @honey{3-4%tbsp}, @egg{1}, @water{}.",
        "",
        "Whisk the @all-purpose flour{2.5%cups}(sifted) and @baking powder{1%tbsp}.",
        "",
        "Cut in the @butter{1/2%cups}(cold), then more @butter{1/2%cups}.",
        "",
        "Bake.",
        "",
      ].join("\n"),
    );
  });

  test("without headings: a line with an amount is an ingredient, any other a step", () => {
    expect(importRecipe("2 cups flour\n1 lb sugar\n1. Mix the flour.\nBake it.\n")).toBe(
      "Gather @sugar{1%lb}.\n\nMix the @flour{2%cups}.\n\nBake it.\n",
    );
    expect(importRecipe("Just bake.")).toBe("Just bake.\n");
    expect(importRecipe("ingredients\n2 0/0 g x\n")).toBe("Gather @x{2%g}.\n");
  });
});

describe("an import in place of a recipe", { tags: ["smoke"] }, () => {
  test("keeps the facts at the top, adding only what they lack", () => {
    const there = "---\nservings: 8\ncuisine: American\n---\n\nOld steps.\n";
    expect(keepFacts(there, "---\nservings: 4\n---\n\nNew steps.\n")).toBe(
      "---\nservings: 8\ncuisine: American\n---\n\nNew steps.\n",
    );
    expect(keepFacts("---\ncuisine: Thai\n---\nOld.\n", "---\nservings: 4\n---\n\nNew.\n")).toBe(
      "---\ncuisine: Thai\nservings: 4\n---\n\nNew.\n",
    );
    expect(keepFacts(there, "New steps.\n")).toBe(
      "---\nservings: 8\ncuisine: American\n---\n\nNew steps.\n",
    );
    // None there: the import as it is.
    expect(keepFacts("Old.\n", "New.\n")).toBe("New.\n");
    // A key with signs a pattern would read is matched as written.
    expect(keepFacts(there, "---\nyield (a: 2\nservings: 4\n---\n\nNew.\n")).toBe(
      "---\nservings: 8\ncuisine: American\nyield (a: 2\n---\n\nNew.\n",
    );
  });

  test("an ingredient is marked only as a word of its own, the longest name first", () => {
    expect(
      importRecipe(
        [
          "Ingredients",
          "2 tbsp oil",
          "1 tsp salt",
          "1 egg",
          "1/4 cup olive oil",
          "Steps",
          "Bring water to a boil with unsalted butter, eggshells and the veggies.",
          "Stir in the olive oil, then the oil; add salt.",
        ].join("\n"),
      ),
    ).toBe(
      [
        "Gather @egg{1}.",
        "",
        "Bring water to a boil with unsalted butter, eggshells and the veggies.",
        "",
        "Stir in the @olive oil{1/4%cups}, then the @oil{2%tbsp}; add @salt{1%tsp}.",
        "",
      ].join("\n"),
    );
  });

  test("a step that says how much it makes is kept; a line that says only that is the servings", () => {
    expect(
      importRecipe(
        "Ingredients\n2 tbsp oil\nSteps\nAdd oil and salt. Makes 12 muffins.\nThis makes 12 cookies; cool on a rack.\n",
      ),
    ).toBe(
      "---\nservings: 12\n---\n\nAdd @oil{2%tbsp} and salt. Makes 12 muffins.\n\nThis makes 12 cookies; cool on a rack.\n",
    );
    expect(
      importRecipe(
        "Ingredients\n2 tbsp oil\nSteps\nHeat the oil.\nMakes 12 muffins.\nYield: 6 servings\n",
      ),
    ).toBe("---\nservings: 12\n---\n\nHeat the @oil{2%tbsp}.\n");
  });
});
