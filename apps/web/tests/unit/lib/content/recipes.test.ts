// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Recipes from their Cooklang files: the facts on top checked, the steps read into ingredients,
// sections, steps and timers, swaps tied to an ingredient, and the cup weights file.
// @vitest-environment node
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { tempDir } from "@markurtz/testing/fs";
import { readCollections, readLabels } from "../../../../src/lib/content/files";
import { gearIndex } from "../../../../src/lib/toolkit";
import { ContentError } from "../../../../src/lib/content/load";
import { buildRecord, buildRecordFile } from "../../../helpers/builders";
import {
  linkRecipes,
  readRecipe,
  readRecipes,
  readWeights,
  withPhotos,
  type Recipe,
} from "../../../../src/lib/content/recipes";

const labels = readLabels();

/** A recipe file: facts as YAML lines, then the steps. */
const file = (facts: string, body: string): string => `---\n${facts}\n---\n\n${body}\n`;

const FACTS = "title: Toast\nyear: 2024\ncourse: breakfast\nservings: 2";

const read = (body: string, facts = FACTS): Recipe =>
  readRecipe("recipes/toast.cook", "toast", file(facts, body), labels);

/** The parts of a recipe's first step. */
const firstParts = (body: string) => read(body).sections[0]?.steps[0]?.parts;

/** What reading a file throws, as its issues. */
const issuesOf = (body: string, facts = FACTS): readonly string[] => {
  try {
    read(body, facts);
  } catch (e) {
    expect(e).toBeInstanceOf(ContentError);
    return (e as ContentError).issues;
  }
  throw new Error("the recipe read without an error");
};

describe("readRecipe: ingredients", { tags: ["sanity"] }, () => {
  test("each marked ingredient has its amount and unit, or its words, and notes and optional marks", () => {
    const r = read(
      [
        "Toast @bread{2%slices}(thick) with @butter{1 1/2%tbsp} and @salt{a pinch}.",
        "Top with @?honey{1/4%cup} and @jam{1-2%tbsp}, or @lemon{=1}.",
      ].join("\n\n"),
    );
    expect(r.ingredients).toEqual([
      {
        name: "bread",
        amount: { from: 2, unit: "slices", fixed: false },
        optional: false,
        note: "thick",
      },
      { name: "butter", amount: { from: 1.5, unit: "tbsp", fixed: false }, optional: false },
      { name: "salt", words: "a pinch", optional: false },
      { name: "honey", amount: { from: 0.25, unit: "cup", fixed: false }, optional: true },
      { name: "jam", amount: { from: 1, to: 2, unit: "tbsp", fixed: false }, optional: false },
      { name: "lemon", amount: { from: 1, unit: "", fixed: true }, optional: false },
    ]);
  });

  test("a file whose steps mark no ingredient, or whose unit can't be read, fails and names the problem", () => {
    expect(issuesOf("Just toast it.")).toEqual(["the steps mark no ingredients; mark each with @"]);
    expect(issuesOf("Use @flour{1%c.u.p}.")).toEqual([`flour: the unit "c.u.p" can't be read`]);
  });
});

describe("readRecipe: sections, steps and timers", { tags: ["sanity"] }, () => {
  const r = read(
    [
      "== Dough ==",
      "Mix @flour{2%cups} and @water{1%cup} in a #bowl{}.",
      "Rest it for ~rest{30%minutes}.",
      "== Bake ==",
      "> Any oven works.",
      "Bake in a #pan{} for ~{1-2%hours}, then brush with @water{}.",
    ].join("\n\n"),
  );

  test("named parts keep their names, and steps number through the whole recipe", () => {
    expect(r.sections.map((s) => s.name)).toEqual(["Dough", "Bake"]);
    expect(r.sections.map((s) => s.steps.map((st) => st.n))).toEqual([[1, 2], [3]]);
  });

  test("a step's words, ingredients, tools and timers are its parts; timers never scale, and a step lists the ingredients it uses once", () => {
    const [mix, rest] = r.sections[0]?.steps ?? [];
    expect(mix?.parts).toEqual([
      { kind: "text", text: "Mix " },
      { kind: "ingredient", index: 0 },
      { kind: "text", text: " and " },
      { kind: "ingredient", index: 1 },
      { kind: "text", text: " in a " },
      { kind: "tool", name: "bowl" },
      { kind: "text", text: "." },
    ]);
    expect(mix?.uses).toEqual([0, 1]);
    expect(rest?.parts).toContainEqual({
      kind: "timer",
      amount: { from: 30, unit: "minutes", fixed: true },
      name: "rest",
    });
    expect(rest?.uses).toEqual([]);
    const bake = r.sections[1]?.steps[0];
    expect(bake?.parts).toContainEqual({
      kind: "timer",
      amount: { from: 1, to: 2, unit: "hours", fixed: true },
      name: undefined,
    });
    expect(bake?.parts.filter((p) => p.kind === "ingredient")).toHaveLength(1);
  });

  test("tools are listed once, and a note between steps is kept apart from them", () => {
    expect(r.tools).toEqual(["bowl", "pan"]);
    expect(r.notes).toEqual(["Any oven works."]);
  });

  test("a number in the words is written back as it was, a timer without a number drops out, and one without a unit keeps none", () => {
    expect(firstParts("Heat the oven to 425°F, rub with @oil{}.")).toContainEqual({
      kind: "text",
      text: "425°F",
    });
    expect(firstParts("Wait ~{a while} with @oil{}.")).toContainEqual({ kind: "text", text: "" });
    expect(firstParts("Rest ~{20}, add @oil{}.")).toContainEqual({
      kind: "timer",
      amount: { from: 20, unit: "", fixed: true },
      name: undefined,
    });
  });

  test("a recipe with one part has one unnamed section", () => {
    const one = read("Spread @butter{1%tbsp}.\n\nEat it.");
    expect(one.sections).toHaveLength(1);
    expect(one.sections[0]?.name).toBeUndefined();
    expect(one.sections[0]?.steps.map((s) => s.n)).toEqual([1, 2]);
  });
});

describe("readRecipe: facts", { tags: ["sanity"] }, () => {
  test("prep and cook times add up to the total, and the line says what it serves and how long", () => {
    const r = read(
      "Toast @bread{2%slices}.",
      `${FACTS}\nprep time: 5 minutes\ncook time: 1 hr 15 min`,
    );
    expect([r.prep, r.cook, r.total]).toEqual([5, 75, 80]);
    expect(r.line).toMatch(/^Toast\. Serves 2, ready in /);
    const made = read("Toast @bread{2%slices}.", `${FACTS}\nyield: Four slices`);
    expect(made.total).toBeUndefined();
    expect(made.line).toBe("Toast. Makes four slices.");
  });

  test("one time alone is the total", () => {
    expect(read("Toast @bread{2}.", `${FACTS}\nprep time: 5 minutes`).total).toBe(5);
    expect(read("Toast @bread{2}.", `${FACTS}\ncook time: 2 hours`).total).toBe(120);
  });

  test("facts that aren't a list of facts fail as a whole", () => {
    expect(issuesOf("@bread{2}", "just words")[0]).toMatch(/^facts: /);
  });

  test("a time with no unit, an unknown course and a file with no facts fail with their file", () => {
    expect(issuesOf("@bread{2}", `${FACTS}\nprep time: soon`)).toEqual([
      `prep time: "soon" isn't a time, such as "15 minutes"`,
    ]);
    expect(issuesOf("@bread{2}", FACTS.replace("breakfast", "brunch")).join(" ")).toMatch(
      /unknown recipe course label "brunch"/,
    );
    expect(() => readRecipe("recipes/x.cook", "x", "@bread{2}", labels)).toThrow(
      /recipes\/x\.cook[\s\S]*--- above and below/,
    );
  });

  test("swaps are kept by the ingredient they replace, with the same amount by default", () => {
    const r = read(
      "Spread @butter{1%tbsp}.",
      `${FACTS}\nswaps:\n  butter:\n    - use: olive oil\n      ratio: 0.75\n      note: Softer.\n    - use: ghee`,
    );
    expect(r.swaps).toEqual({
      butter: [
        { use: "olive oil", ratio: 0.75, note: "Softer." },
        { use: "ghee", ratio: 1 },
      ],
    });
  });

  test("a swap for an ingredient the steps don't use fails", () => {
    expect(
      issuesOf("Spread @butter{1%tbsp}.", `${FACTS}\nswaps:\n  lard:\n    - use: ghee`),
    ).toEqual([`swaps: "lard" isn't an ingredient in the steps`]);
  });

  test("its gear defaults to none, and a name Toolkit doesn't list fails when Toolkit is given", () => {
    expect(read("Toast @bread{2}.").gear).toEqual([]);
    const gear = gearIndex(readCollections().toolkit);
    const raw = file(`${FACTS}\ngear: [EOS R8, A spoon]`, "Toast @bread{2}.");
    expect(readRecipe("recipes/toast.cook", "toast", raw, labels).gear).toEqual([
      "EOS R8",
      "A spoon",
    ]);
    expect(() => readRecipe("recipes/toast.cook", "toast", raw, labels, gear)).toThrow(
      /gear: "A spoon" isn't in Toolkit/,
    );
    const root = tempDir();
    mkdirSync(join(root, "recipes"));
    writeFileSync(join(root, "recipes", "toast.cook"), raw);
    expect(() => readRecipes(root, labels, gear)).toThrow(/A spoon/);
  });

  test("a recipe's photo and retired numbers are its media record's, not its facts'", () => {
    expect(issuesOf("Toast @bread{2}.", `${FACTS}\nretired: [1, 3]`)[0]).toMatch(/retired/);
    expect(issuesOf("Toast @bread{2}.", `${FACTS}\nimage: lab/recipes/toast/01`)[0]).toMatch(
      /image/,
    );
  });

  test("a recipe's own cup weights are kept, and default to none", () => {
    const r = read("Mix @flour{1%cup}.", `${FACTS}\nweights:\n  flour: 125`);
    expect(r.weights).toEqual({ flour: 125 });
    expect(read("Mix @flour{1%cup}.").weights).toEqual({});
  });
});

/** A recipe that uses the green sauce, with a swap for it. */
const toast = (): Recipe =>
  read(
    "Spread @./sauce{2%tbsp} on @bread{2%slices}.",
    `${FACTS}\nswaps:\n  sauce:\n    - use: butter\n  bread:\n    - use: crackers`,
  );

describe("links between recipes", { tags: ["sanity"] }, () => {
  const sauce = readRecipe(
    "recipes/sauce.cook",
    "sauce",
    file("title: Green sauce\nyear: 2024\ncourse: sauce\nservings: 4", "Blend @parsley{1%cup}."),
    labels,
  );
  test("an ingredient written @./slug is that recipe, named by its title, swaps and all", () => {
    expect(toast().ingredients[0]).toMatchObject({ name: "sauce", recipe: "sauce" });
    const [linked] = linkRecipes([toast(), sauce], (s) => s);
    expect(linked?.ingredients.map((i) => [i.name, i.recipe])).toEqual([
      ["Green sauce", "sauce"],
      ["bread", undefined],
    ]);
    expect(Object.keys(linked?.swaps ?? {})).toEqual(["Green sauce", "bread"]);
    // A recipe with no links comes back as it was.
    expect(linkRecipes([sauce], (s) => s)[0]).toBe(sauce);
  });

  test("a link to a missing recipe, or one outside the folder, stops the build", () => {
    expect(() => linkRecipes([toast()], (s) => `recipes/${s}.cook`)).toThrow(
      /recipes\/toast\.cook[\s\S]*no recipe "sauce"/,
    );
    expect(() => read("Spread @./sauces/green{2%tbsp}.")).toThrow(
      /link another recipe as @\.\/<slug>/,
    );
    expect(() => read("Spread @./sauces/green{2%tbsp}.")).toThrow(ContentError);
  });

  test("readRecipes reads other folders with the content folder and links across them", () => {
    const root = tempDir();
    const more = tempDir();
    mkdirSync(join(root, "recipes"));
    writeFileSync(join(root, "recipes", "toast.cook"), file(FACTS, "Spread @./sauce{2%tbsp}."));
    writeFileSync(
      join(more, "sauce.cook"),
      file("title: Green sauce\nyear: 2024\ncourse: sauce\nservings: 4", "Blend @parsley{1%cup}."),
    );
    const read2 = readRecipes(root, labels, undefined, [more]);
    // Sauces come before breakfast in the courses' order.
    expect(read2.map((r) => r.slug)).toEqual(["sauce", "toast"]);
    expect(read2[1]?.ingredients[0]?.name).toBe("Green sauce");
    expect(() => readRecipes(root, labels, undefined, [tempDir()])).toThrow(/no recipe "sauce"/);
  });
});

describe("readRecipes and readWeights", { tags: ["sanity"] }, () => {
  test("recipes come in the courses' order, newest first in each, then by title", () => {
    const root = tempDir();
    mkdirSync(join(root, "recipes"));
    const put = (slug: string, title: string, year: number, course: string): void =>
      writeFileSync(
        join(root, "recipes", `${slug}.cook`),
        file(`title: ${title}\nyear: ${year}\ncourse: ${course}\nservings: 1`, "Use @salt{1%tsp}."),
      );
    put("b", "Beta", 2020, "side");
    put("a", "Alpha", 2020, "side");
    put("c", "Gamma", 2024, "side");
    put("d", "Delta", 2010, "main");
    writeFileSync(join(root, "recipes", "notes.txt"), "not a recipe");
    expect(readRecipes(root, labels).map((r) => r.slug)).toEqual(["d", "c", "a", "b"]);
    expect(readRecipes(tempDir(), labels)).toEqual([]);
  });

  test("every real recipe reads", () => {
    const real = readRecipes("src/content", labels);
    expect(real.length).toBeGreaterThan(0);
    for (const r of real) expect(r.ingredients.length).toBeGreaterThan(0);
  });

  test("the weights file gives grams in a cup by ingredient, none when it's missing, and a bad one fails", () => {
    expect(readWeights("src/content")["all-purpose flour"]).toBe(120);
    expect(readWeights(tempDir())).toEqual({});
    const root = tempDir();
    writeFileSync(join(root, "weights.yaml"), "flour: lots\n");
    expect(() => readWeights(root)).toThrow(/weights\.yaml[\s\S]*flour/);
    const empty = tempDir();
    writeFileSync(join(empty, "weights.yaml"), "");
    expect(readWeights(empty)).toEqual({});
  });
});

/** Two of the real recipes. */
const list = () => readRecipes("src/content", readLabels()).slice(0, 2);
/** A recipe record whose cover is picture n. */
const record = (n: number) =>
  buildRecord({ kind: "recipe", files: [buildRecordFile({ n })], cover: n });
/** withPhotos with a stray recipe record, live or draft. */
const stray = (live: boolean) => () =>
  withPhotos(list(), {
    records: new Map(live ? [["lab/recipes/nowhere", record(1)]] : []),
    drafts: new Set(live ? [] : ["lab/recipes/nowhere"]),
  });

describe("withPhotos", { tags: ["sanity"] }, () => {
  test("a recipe takes its photo from its record's cover; one with none has no photo", () => {
    const [a, b] = list();
    const path = `lab/recipes/${a?.slug}`;
    const out = withPhotos(list(), { records: new Map([[path, record(3)]]), drafts: new Set() });
    expect(out[0]?.image).toBe(`${path}/03`);
    expect(out[1]?.slug).toBe(b?.slug);
    expect(out[1]?.image).toBeUndefined();
  });

  test("a draft record leaves its recipe out", () => {
    const [a] = list();
    const out = withPhotos(list(), {
      records: new Map(),
      drafts: new Set([`lab/recipes/${a?.slug}`]),
    });
    expect(out.map((r) => r.slug)).not.toContain(a?.slug);
  });

  test("a recipe record for no recipe fails and names it, live or draft", () => {
    for (const live of [true, false]) {
      expect(stray(live)).toThrow(ContentError);
      expect(stray(live)).toThrow(/lab\/recipes\/nowhere\.yaml: no recipe "nowhere"/);
    }
  });
});
