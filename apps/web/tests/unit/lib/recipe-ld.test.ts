// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import { describe, expect, test } from "vitest";
import { absolute } from "../../../src/lib/config";
import { recipes, type Recipe } from "../../../src/lib/content";
import { pageContext } from "../../../src/lib/html";
import { recipeLd } from "../../../src/lib/recipe-ld";
import { siteConfig } from "../../../src/site.config";

const bySlug = (slug: string): Recipe => {
  const r = recipes.find((x) => x.slug === slug);
  if (!r) throw new Error(`no recipe ${slug}`);
  return r;
};

/** A recipe's block on its own page, with its own photo. */
const ldOf = (r: Recipe): Record<string, unknown> =>
  recipeLd(r, pageContext(`lab/recipes/${r.slug}/`), r.image ?? "site/coming-soon");

/** A small recipe of one part, with every kind of step piece. */
const SMALL: Recipe = {
  ...bySlug("weeknight-chili"),
  slug: "toast",
  title: "Toast",
  line: "Bread, toasted.",
  year: 2020,
  course: "main",
  servings: 2,
  yield: undefined,
  prep: undefined,
  cook: 45,
  total: undefined,
  cuisine: undefined,
  tags: [],
  tools: [],
  video: "abc123def45",
  source: { label: "A friend" },
  ingredients: [
    { name: "bread", amount: { from: 2, unit: "slices" }, optional: false },
    { name: "butter", words: "a knob", optional: false, note: "softened" },
    { name: "salt", optional: true },
  ],
  sections: [
    {
      steps: [
        {
          n: 1,
          uses: [0, 1],
          parts: [
            { kind: "text", text: "Toast " },
            { kind: "ingredient", index: 0 },
            { kind: "text", text: " in a " },
            { kind: "tool", name: "toaster" },
            { kind: "text", text: " for " },
            { kind: "timer", amount: { from: 2, to: 3, unit: "minutes" } },
            { kind: "text", text: ", then spread on the " },
            { kind: "ingredient", index: 1 },
            { kind: "ingredient", index: 9 },
            { kind: "text", text: ". " },
          ],
        },
      ],
    },
  ],
};

describe("recipeLd", { tags: ["sanity"] }, () => {
  test("describes a recipe of named parts with its facts, times and photo", () => {
    const r = bySlug("weeknight-chili");
    const ld = ldOf(r);
    expect(ld).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: r.title,
      description: r.line,
      author: { "@type": "Person", name: siteConfig.name },
      datePublished: "2024",
      prepTime: "PT15M",
      cookTime: "PT1H",
      totalTime: "PT1H15M",
      recipeYield: "6",
      recipeCategory: "main",
      recipeCuisine: "Texan",
      keywords: r.tags.join(", "),
      tool: [{ "@type": "HowToTool", name: "large pot" }],
    });
    const image = (ld["image"] as string[])[0] ?? "";
    expect(image.startsWith(new URL(absolute()).origin)).toBe(true);
    expect(ld["recipeIngredient"]).toContain("2 lb ground beef");
    expect(ld["recipeIngredient"]).toContain("2–3 cloves garlic, minced");
    const sections = ld["recipeInstructions"] as { name: string; itemListElement: unknown[] }[];
    expect(sections.map((s) => s.name)).toEqual(["The base", "The simmer"]);
    expect(sections[0]?.itemListElement[0]).toEqual({
      "@type": "HowToStep",
      text: "Brown ground beef in a large pot over medium-high heat for 8–10 minutes, breaking it up as it cooks.",
    });
  });

  test("gives a yield as written, when the recipe has one", () => {
    expect(ldOf(bySlug("brown-butter-cookies"))["recipeYield"]).toBe("24 cookies");
  });

  test("lists one part's steps flat, with its words, video and source", () => {
    const ld = ldOf(SMALL);
    expect(ld["recipeInstructions"]).toEqual([
      {
        "@type": "HowToStep",
        text: "Toast bread in a toaster for 2–3 minutes, then spread on the butter.",
      },
    ]);
    expect(ld["recipeIngredient"]).toEqual(["2 slices bread", "a knob butter, softened", "salt"]);
    expect(ld["recipeYield"]).toBe("2");
    expect(ld["cookTime"]).toBe("PT45M");
    expect(ld["video"]).toEqual({
      "@type": "VideoObject",
      name: "Toast",
      description: "Bread, toasted.",
      thumbnailUrl: "https://i.ytimg.com/vi/abc123def45/hqdefault.jpg",
      embedUrl: "https://www.youtube-nocookie.com/embed/abc123def45",
    });
    expect(ld["isBasedOn"]).toBe("A friend");
  });

  test("held marks stay out of what search engines read: a guess keeps its words, an ask goes", () => {
    const held: Recipe = {
      ...SMALL,
      title: "⟦Toast⟧",
      line: "Bread, toasted [confirm how long].",
      ingredients: [
        { name: "⟦rye⟧ bread", amount: { from: 2, unit: "slices" }, optional: false },
        { name: "butter", words: "a knob", optional: false, note: "⟦softened⟧" },
      ],
      sections: [
        {
          name: "⟦First⟧",
          steps: [
            {
              n: 1,
              uses: [0],
              parts: [
                { kind: "text", text: "Toast the " },
                { kind: "ingredient", index: 0 },
                { kind: "text", text: " [confirm setting] until ⟦golden⟧." },
              ],
            },
          ],
        },
      ],
    };
    const text = JSON.stringify(ldOf(held));
    expect(text).not.toMatch(/[⟦⟧]|\[confirm/);
    const ld = ldOf(held);
    expect([ld["name"], ld["description"]]).toEqual(["Toast", "Bread, toasted."]);
    expect(ld["recipeIngredient"]).toEqual(["2 slices rye bread", "a knob butter, softened"]);
    expect(ld["recipeInstructions"]).toEqual([
      {
        "@type": "HowToSection",
        name: "First",
        itemListElement: [{ "@type": "HowToStep", text: "Toast the rye bread until golden." }],
      },
    ]);
    expect(ld["video"]).toMatchObject({ name: "Toast", description: "Bread, toasted." });
  });

  test("leaves out what the recipe doesn't have", () => {
    const ld = ldOf({ ...SMALL, video: undefined, source: undefined });
    for (const key of [
      "prepTime",
      "totalTime",
      "recipeCuisine",
      "keywords",
      "tool",
      "video",
      "isBasedOn",
    ])
      expect(ld).not.toHaveProperty(key);
  });

  test("names a part without its own name after the recipe, and links a source with an address", () => {
    const ld = ldOf({
      ...SMALL,
      source: { label: "A book", url: "https://example.com/book" },
      sections: [{ name: "First", steps: [] }, ...SMALL.sections],
    });
    const sections = ld["recipeInstructions"] as { name: string }[];
    expect(sections.map((s) => s.name)).toEqual(["First", "Toast"]);
    expect(ld["isBasedOn"]).toBe("https://example.com/book");
  });
});
