// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Recipes from their folders: the page document's keys and the Cooklang file's facts checked, the
// steps read into ingredients, sections, steps and timers, swaps tied to an ingredient, and the cup
// weights file.
// @vitest-environment node
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { tempDir } from "@markurtz/testing/fs";
import { CONTENT_DIR, readLabels } from "../../../../src/lib/content/files";
import { gearIndex } from "../../../../src/lib/toolkit";
import { content } from "../../../../src/lib/content";
import { ContentError } from "../../../../src/lib/content/problems";
import { buildRecord, buildRecordFile } from "../../../helpers/builders";
import {
  readRecipes,
  readWeights,
  withPhotos,
  type Recipe,
} from "../../../../src/lib/content/recipes";

const labels = readLabels();

/** The keys that go in a recipe's page document; the rest go on top of its Cooklang file. */
const PAGE_KEYS = new Set([
  "title",
  "date",
  "course",
  "group",
  "tags",
  "priority",
  "video",
  "gear",
  "top",
  "covers",
  "draft",
]);

/** Shared keys stay on top; a recipe's own keys go under facts. */
const SHARED = new Set(["title", "date", "tags", "priority", "draft", "top", "covers"]);

/** A recipe's page.yaml in the short form, from its keys as YAML lines (a key and any indented lines under it). */
const shortPage = (lines: string): string => {
  const top: string[] = [];
  const facts: string[] = [];
  let into = top;
  for (const line of lines.split("\n").filter(Boolean)) {
    if (!line.startsWith(" ")) into = SHARED.has(line.split(":")[0] ?? "") ? top : facts;
    into.push(line);
  }
  return [...top, ...(facts.length ? ["facts:", ...facts.map((l) => `  ${l}`)] : [])].join("\n");
};

/**
 * A recipe's two files from YAML lines: its page keys in page.yaml, the other facts on top of its
 * Cooklang file, then the steps.
 */
const files = (facts: string, body: string): { page: string; cook: string } => {
  const page: string[] = [];
  const cook: string[] = [];
  let into = cook;
  for (const line of facts.split("\n")) {
    if (!line.startsWith(" ")) into = PAGE_KEYS.has(line.split(":")[0] ?? "") ? page : cook;
    into.push(line);
  }
  return { page: shortPage(page.join("\n")), cook: `---\n${cook.join("\n")}\n---\n\n${body}\n` };
};

/** Writes a recipe's folder into a folder of recipes. */
const put = (dir: string, slug: string, facts: string, body: string): void => {
  const { page, cook } = files(facts, body);
  mkdirSync(join(dir, slug), { recursive: true });
  writeFileSync(join(dir, slug, "page.yaml"), page);
  writeFileSync(join(dir, slug, "recipe.cook"), cook);
};

const FACTS = "title: Toast\ndate: 2024\ncourse: breakfast\nservings: 2";

/** The toast recipe read from a folder of its own, by its two files, with Toolkit's gear if given. */
const readFiles = (
  { page, cook }: { readonly page: string; readonly cook: string },
  gear?: Parameters<typeof readRecipes>[2],
): Recipe => {
  const root = tempDir({
    "lab/recipes/toast/page.yaml": page,
    "lab/recipes/toast/recipe.cook": cook,
  });
  return readRecipes(root, labels, gear, [], true)[0] as Recipe;
};

const read = (body: string, facts = FACTS): Recipe => readFiles(files(facts, body));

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

describe("a recipe's ingredients", { tags: ["sanity"] }, () => {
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

  test("a draft is still being written: steps that mark nothing yet are fine", () => {
    expect(read("[confirm the steps]", `${FACTS}\ndraft: true`).ingredients).toEqual([]);
  });
});

/** A recipe in two named parts, with timers. */
const kneaded = (): Recipe =>
  read(
    [
      "== Dough ==",
      "Mix @flour{2%cups} and @water{1%cup} in a #bowl{}.",
      "Rest it for ~rest{30%minutes}.",
      "== Bake ==",
      "> Any oven works.",
      "Bake in a #pan{} for ~{1-2%hours}, then brush with @water{}.",
    ].join("\n\n"),
  );

describe("a recipe's sections, steps and timers", { tags: ["sanity"] }, () => {
  test("named parts keep their names, and steps number through the whole recipe", () => {
    const r = kneaded();
    expect(r.sections.map((s) => s.name)).toEqual(["Dough", "Bake"]);
    expect(r.sections.map((s) => s.steps.map((st) => st.n))).toEqual([[1, 2], [3]]);
  });

  test("a step's words, ingredients, tools and timers are its parts; timers never scale, and a step lists the ingredients it uses once", () => {
    const r = kneaded();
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
    const r = kneaded();
    expect(r.tools).toEqual(["bowl", "pan"]);
    expect(r.notes).toEqual(["Any oven works."]);
  });

  test("a number in the words is written back as it was, a timer without a number drops out, and one without a unit keeps none", () => {
    expect(firstParts("Heat the oven to 425°F, rub with @oil{}.")).toContainEqual({
      kind: "text",
      text: "425°F",
    });
    // A unit that is a word keeps its space; a range's two ends both stay.
    const said = (body: string): string =>
      (firstParts(body) ?? []).map((p) => (p.kind === "text" ? p.text : "@")).join("");
    expect(said("Simmer about 30 minutes with 1 cup of the @stock{}.")).toBe(
      "Simmer about 30 minutes with 1 cup of the @.",
    );
    expect(said("Heat the oven to 425 to 450°F, rub with @oil{}.")).toBe(
      "Heat the oven to 425 to 450°F, rub with @.",
    );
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

describe("a recipe's facts", { tags: ["sanity"] }, () => {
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
    const page = "title: Toast\ndate: 2024\ncourse: breakfast";
    expect(issuesOf("@bread{2}", `${page}\njust words`)[0]).toMatch(/^facts: /);
    expect(issuesOf("@bread{2}", "just words")[0]).toMatch(/^title: /);
  });

  test("a time with no unit, an unknown course and a file with no facts fail with their file", () => {
    expect(issuesOf("@bread{2}", `${FACTS}\nprep time: soon`)).toEqual([
      `prep time: "soon" isn't a time, such as "15 minutes"`,
    ]);
    // The whole of a time is read, and it is more than none.
    for (const bad of ["15 minutes or 30 seconds", "about 1 hour", "0 minutes"])
      expect(issuesOf("@bread{2}", `${FACTS}\nprep time: ${bad}`)).toEqual([
        `prep time: "${bad}" isn't a time, such as "15 minutes"`,
      ]);
    expect(read("@bread{2}", `${FACTS}\nprep time: 1 hr 15 min`).prep).toBe(75);
    expect(issuesOf("@bread{2}", FACTS.replace("breakfast", "brunch")).join(" ")).toMatch(
      /unknown recipes\.course label "brunch"/,
    );
    expect(() =>
      readFiles({
        page: shortPage("title: X\ndate: 2024\ncourse: breakfast"),
        cook: "@bread{2}",
      }),
    ).toThrow(/lab\/recipes\/toast\/recipe\.cook[\s\S]*--- above and below/);
    expect(() => read("@bread{2}", FACTS.replace("date: 2024", "date: soon"))).toThrow(
      /lab\/recipes\/toast\/page\.yaml is not valid/,
    );
  });

  test("a source's link is a web address and a video is a YouTube id, as elsewhere on the site", () => {
    const good = read(
      "@bread{2}",
      `${FACTS}\nvideo: dQw4w9WgXcQ\nsource:\n  label: A book\n  url: https://x.test/book`,
    );
    expect(good.video).toBe("dQw4w9WgXcQ");
    expect(good.source?.url).toBe("https://x.test/book");
    expect(
      issuesOf("@bread{2}", `${FACTS}\nsource:\n  label: A book\n  url: "javascript:alert(1)"`),
    ).toEqual([expect.stringMatching(/^source\.url: /)]);
    expect(() => read("@bread{2}", `${FACTS}\nvideo: https://youtu.be/dQw4w9WgXcQ`)).toThrow(
      /page\.yaml is not valid[\s\S]*video: a YouTube video's id/,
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

  test("a swap may give its own amount, or leave the ingredient out", () => {
    const r = read(
      "Fry @sage{12-15%leaves} with @bacon{2%slices}.",
      `${FACTS}\nswaps:\n  sage:\n    - use: marjoram\n      amount: 1\n      unit: tbsp\n  bacon:\n    - out: true\n      note: For a vegetarian plate.`,
    );
    expect(r.swaps).toEqual({
      sage: [{ use: "marjoram", ratio: 1, amount: 1, unit: "tbsp" }],
      bacon: [{ use: "", out: true, ratio: 1, note: "For a vegetarian plate." }],
    });
  });

  test.each([
    ["- use: ghee\n      out: true", /`use`, or `out: true`/],
    ["- note: Skip it.", /`use`, or `out: true`/],
    ["- use: ghee\n      ratio: 2\n      amount: 1", /a `ratio` or its own `amount`/],
    ["- out: true\n      unit: tbsp", /has no ratio, amount or unit/],
  ])("a swap written two ways at once fails: %s", (swap, message) => {
    expect(issuesOf("Spread @butter{1%tbsp}.", `${FACTS}\nswaps:\n  butter:\n    ${swap}`)).toEqual(
      [expect.stringMatching(message)],
    );
  });

  test("a swap for an ingredient the steps don't use fails", () => {
    expect(
      issuesOf("Spread @butter{1%tbsp}.", `${FACTS}\nswaps:\n  lard:\n    - use: ghee`),
    ).toEqual([`swaps: "lard" isn't an ingredient in the steps`]);
  });

  test("its gear defaults to none, and a name Toolkit doesn't list fails when Toolkit is given", () => {
    expect(read("Toast @bread{2}.").gear).toEqual([]);
    const gear = gearIndex(content.toolkit);
    const facts = `${FACTS}\ngear: [EOS R8, A spoon]`;
    const raw = files(facts, "Toast @bread{2}.");
    expect(readFiles(raw).gear).toEqual(["EOS R8", "A spoon"]);
    expect(() => readFiles(raw, gear)).toThrow(
      /toast\/page\.yaml[\s\S]*gear: "A spoon" isn't in Toolkit/,
    );
    const root = tempDir();
    put(join(root, "lab", "recipes"), "toast", facts, "Toast @bread{2}.");
    expect(() => readRecipes(root, labels, gear)).toThrow(/A spoon/);
  });

  test("its year is its page's date's, and its covers its page top's", () => {
    const r = read("Toast @bread{2}.", FACTS.replace("date: 2024", "date: 2019-06-02"));
    expect([r.year, r.covers]).toEqual([2019, []]);
    const top = read("Toast @bread{2}.", `${FACTS}\ntop: side\ncovers: [2]`);
    expect(top.covers).toEqual([2]);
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

/** The toast that uses the green sauce, with a swap for it, beside these other recipes. */
const readToast = (others: Record<string, readonly [facts: string, body: string]>): Recipe[] => {
  const root = tempDir();
  const dir = join(root, "lab", "recipes");
  put(
    dir,
    "toast",
    `${FACTS}\nswaps:\n  sauce:\n    - use: butter\n  bread:\n    - use: crackers`,
    "Spread @./sauce{2%tbsp} on @bread{2%slices}.",
  );
  for (const [slug, [facts, body]] of Object.entries(others)) put(dir, slug, facts, body);
  return readRecipes(root, labels);
};

describe("links between recipes", { tags: ["sanity"] }, () => {
  const SAUCE = [
    "title: Green sauce\ndate: 2024\ncourse: sauce\nservings: 4",
    "Blend @parsley{1%cup}.",
  ] as const;

  test("an ingredient written @./slug is that recipe, named by its title, swaps and all", () => {
    const [sauce, linked] = readToast({ sauce: SAUCE });
    expect(linked?.ingredients.map((i) => [i.name, i.recipe])).toEqual([
      ["Green sauce", "sauce"],
      ["bread", undefined],
    ]);
    expect(Object.keys(linked?.swaps ?? {})).toEqual(["Green sauce", "bread"]);
    // A recipe with no links keeps its own names.
    expect(sauce?.ingredients.map((i) => [i.name, i.recipe])).toEqual([["parsley", undefined]]);
  });

  test("a link to a missing recipe, or one outside the folder, stops the build", () => {
    expect(() => readToast({})).toThrow(/recipes\/toast\/recipe\.cook[\s\S]*no recipe "sauce"/);
    expect(() => read("Spread @./sauces/green{2%tbsp}.")).toThrow(
      /link another recipe as @\.\/<slug>/,
    );
    expect(() => read("Spread @./sauces/green{2%tbsp}.")).toThrow(ContentError);
  });

  test("readRecipes reads other folders with the content folder and links across them", () => {
    const root = tempDir();
    const more = tempDir();
    put(join(root, "lab", "recipes"), "toast", FACTS, "Spread @./sauce{2%tbsp}.");
    put(
      more,
      "sauce",
      "title: Green sauce\ndate: 2024\ncourse: sauce\nservings: 4",
      "Blend @parsley{1%cup}.",
    );
    const read2 = readRecipes(root, labels, undefined, [more]);
    // Sauces come before breakfast in the courses' order.
    expect(read2.map((r) => r.slug)).toEqual(["sauce", "toast"]);
    expect(read2[1]?.ingredients[0]?.name).toBe("Green sauce");
    expect(() => readRecipes(root, labels, undefined, [tempDir()])).toThrow(/no recipe "sauce"/);
  });

  test("a build leaves out a draft recipe: a recipe that uses it names it as a plain ingredient", () => {
    const root = tempDir();
    const dir = join(root, "lab", "recipes");
    put(
      dir,
      "toast",
      `${FACTS}\nswaps:\n  green-sauce:\n    - use: butter`,
      "Spread @./green-sauce{2%tbsp}.",
    );
    put(
      dir,
      "green-sauce",
      "title: Green sauce\ndate: 2024\ncourse: sauce\nservings: 4\ndraft: true",
      "[confirm the steps]",
    );
    const built = readRecipes(root, labels, undefined, [], false);
    expect(built.map((r) => r.slug)).toEqual(["toast"]);
    expect(built[0]?.ingredients[0]).toMatchObject({ name: "green sauce", recipe: undefined });
    expect(Object.keys(built[0]?.swaps ?? {})).toEqual(["green sauce"]);
    // The dev site shows the draft, and the link to it.
    const shown = readRecipes(root, labels, undefined, [], true);
    expect(shown.map((r) => r.slug)).toEqual(["green-sauce", "toast"]);
    expect(shown[1]?.ingredients[0]).toMatchObject({ name: "Green sauce", recipe: "green-sauce" });
  });
});

/** The content problem a read stops with. */
const thrown = (run: () => unknown): ContentError => {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ContentError);
  return caught as ContentError;
};

describe("readRecipes and readWeights", { tags: ["sanity"] }, () => {
  test("recipes come in the courses' order, newest first in each, then by title", () => {
    const root = tempDir();
    const dir = join(root, "lab", "recipes");
    const add = (slug: string, title: string, year: number, course: string): void =>
      put(
        dir,
        slug,
        `title: ${title}\ndate: ${year}\ncourse: ${course}\nservings: 1`,
        "Use @salt{1%tsp}.",
      );
    add("b", "Beta", 2020, "side");
    add("a", "Alpha", 2020, "side");
    add("c", "Gamma", 2024, "side");
    add("d", "Delta", 2010, "main");
    add("_template", "Template", 2010, "main");
    add(".hidden", "Hidden", 2010, "main");
    writeFileSync(join(dir, "notes.txt"), "not a recipe");
    // A stray folder with neither of a recipe's files is no recipe.
    mkdirSync(join(dir, "photos"));
    expect(readRecipes(root, labels).map((r) => r.slug)).toEqual(["d", "c", "a", "b"]);
    expect(readRecipes(tempDir(), labels)).toEqual([]);
  });

  test("a recipe's folder with only one of its two files fails and names the one missing", () => {
    for (const [has, lacks] of [
      ["page.yaml", "recipe.cook"],
      ["recipe.cook", "page.yaml"],
    ] as const) {
      const root = tempDir();
      const dir = join(root, "lab", "recipes", "half");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, has), "title: Half\n");
      expect(() => readRecipes(root, labels)).toThrow(
        new RegExp(`half is not valid:[\\s\\S]*${lacks.replace(".", "\\.")} is missing`),
      );
    }
  });

  test("a mistake in a file's YAML fails as a content problem that names the file", () => {
    const broken = "title: [Toast\n";
    const { cook } = files(FACTS, "@bread{2}");
    expect(thrown(() => readFiles({ page: broken, cook })).file).toMatch(
      /\/lab\/recipes\/toast\/page\.yaml$/,
    );
    const page = files(FACTS, "").page;
    expect(
      thrown(() => readFiles({ page, cook: `---\n${broken}---\n\n@bread{2}\n` })).file,
    ).toMatch(/\/lab\/recipes\/toast\/recipe\.cook$/);
    const root = tempDir();
    writeFileSync(join(root, "site.yaml"), `weights: [flour\n`);
    expect(thrown(() => readWeights(root)).file).toBe(join(root, "site.yaml"));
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
    writeFileSync(join(root, "site.yaml"), "weights:\n  flour: lots\n");
    expect(() => readWeights(root)).toThrow(/site\.yaml[\s\S]*weights\.flour/);
    const empty = tempDir();
    writeFileSync(join(empty, "site.yaml"), "");
    expect(readWeights(empty)).toEqual({});
  });
});

/** Two of the real recipes. */
const list = () => readRecipes("src/content", readLabels()).slice(0, 2);
/** A recipe record whose only picture is picture n. */
const record = (n: number) => buildRecord({ kind: "recipe", files: [buildRecordFile({ n })] });
/** withPhotos with a stray recipe record, live or draft. */
const stray = (live: boolean) => () =>
  withPhotos(list(), {
    records: new Map(live ? [["lab/recipes/nowhere", record(1)]] : []),
    drafts: new Set(live ? [] : ["lab/recipes/nowhere"]),
  });

describe("withPhotos", { tags: ["sanity"] }, () => {
  test("a recipe's photo is its first cover the record shows, else the record's first", () => {
    const [a] = list();
    const path = `lab/recipes/${a?.slug}`;
    const two = buildRecord({
      kind: "recipe",
      files: [buildRecordFile({ n: 1 }), buildRecordFile({ n: 2 })],
    });
    const at = (covers: Recipe["covers"]) =>
      withPhotos([{ ...(a as Recipe), covers }], {
        records: new Map([[path, two]]),
        drafts: new Set(),
      })[0]?.image;
    expect([at([2]), at([9, 2]), at([9]), at([])]).toEqual([
      `${path}/02`,
      `${path}/02`,
      `${path}/01`,
      `${path}/01`,
    ]);
  });

  test("a recipe page's covers must be pictures its record has, unless it is a draft", () => {
    const [a] = list();
    const path = `lab/recipes/${a?.slug}`;
    const r = { ...(a as Recipe), layout: { sections: [], blocks: [], top: { covers: [9] } } };
    expect(() =>
      withPhotos([r], { records: new Map([[path, record(1)]]), drafts: new Set() }),
    ).toThrow(`${path}/page.yaml: top.covers: media.yaml has no item 9`);
    expect(withPhotos([r], { records: new Map(), drafts: new Set([path]) })).toEqual([]);
  });

  test("a recipe takes its photo from its record; one with none has no photo", () => {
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

  test("a recipe that uses a draft names it but doesn't link to it", () => {
    const [a, b] = list() as [Recipe, Recipe];
    const user: Recipe = {
      ...b,
      ingredients: [
        { name: a.title, optional: false, recipe: a.slug },
        { name: "bread", optional: false },
      ],
    };
    const ingredients = (drafts: string[]) =>
      withPhotos([a, user], { records: new Map(), drafts: new Set(drafts) }).find(
        (r) => r.slug === b.slug,
      )?.ingredients;
    expect(ingredients([])?.[0]?.recipe).toBe(a.slug);
    expect(ingredients([`lab/recipes/${a.slug}`])).toEqual([
      { name: a.title, optional: false, recipe: undefined },
      { name: "bread", optional: false },
    ]);
  });

  test("a draft page document leaves its recipe out, its covers unchecked", () => {
    const [a] = list();
    const drafted = {
      ...(a as Recipe),
      draft: true as const,
      layout: { sections: [], blocks: [], top: { covers: [9] } },
    };
    const out = withPhotos([drafted, ...list().slice(1)], {
      records: new Map(),
      drafts: new Set(),
    });
    expect(out.map((r) => r.slug)).not.toContain(a?.slug);
    expect(out).toHaveLength(list().length - 1);
    expect(read("Toast the @bread{1%slice}.", `${FACTS}\ndraft: true`).draft).toBe(true);
    expect(read("Toast the @bread{1%slice}.")).not.toHaveProperty("draft");
  });

  test("a recipe record for no recipe fails and names it, live or draft", () => {
    for (const live of [true, false]) {
      expect(stray(live)).toThrow(ContentError);
      expect(stray(live)).toThrow(/lab\/recipes\/nowhere\/media\.yaml: no recipe "nowhere"/);
    }
  });
  test("a draft recipe the build left out is no stray", () => {
    const drafts = new Set(["lab/recipes/nowhere"]);
    expect(
      withPhotos(list(), { records: new Map(), drafts }, false, new Set(["nowhere"])),
    ).toHaveLength(2);
  });
});

describe("the site's own recipes", { tags: ["sanity"] }, () => {
  test("each says its diet labels, even when it has none, so no recipe is left unlabeled by accident", () => {
    const dir = join(CONTENT_DIR, "lab", "recipes");
    const missing = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .filter((d) => !/^diet:/m.test(readFileSync(join(dir, d.name, "recipe.cook"), "utf8")))
      .map((d) => d.name);
    expect(missing).toEqual([]);
  });
});
