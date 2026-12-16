// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's Recipes: the tab band above the list, then every recipe in the priority timeline, grouped
// by course, with sub-groups (what a recipe is made of) on the rail within a course.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { recipes } from "../../../../../src/lib/content";

const FILE = "lab/recipes/index.astro";

/** The courses with recipes, in their order, each its own rail. */
const COURSES = [
  "Mains",
  "Sides",
  "Salads",
  "Breads",
  "Starters",
  "Sauces",
  "Breakfast",
  "Desserts",
  "Drinks",
];

describe("lab/recipes/index.astro", { tags: ["sanity"] }, () => {
  test("the tab band sit above the list, apart from its course filters, with Recipes current", async () => {
    const { doc } = await renderRoute(FILE);
    const tabs = doc.querySelector("nav.tab-band") as HTMLElement;
    expect(tabs.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
      "../../lab/recipes/",
    );
    expect(tabs.closest("[data-list]")).toBeNull();
    expect(doc.querySelector("[data-list] [data-filters]")).not.toBeNull();
  });

  test("lists every recipe, linking its page, with no toolkit button", async () => {
    const { doc, body } = await renderRoute(FILE);
    const hrefs = [...doc.querySelectorAll("[data-list] a")].map((a) => a.getAttribute("href"));
    for (const r of recipes) expect(hrefs).toContain(`../../lab/recipes/${r.slug}/`);
    expect(doc.querySelector(".actions")).toBeNull();
    expect(body).not.toContain("See my toolkit");
  });

  test("groups the recipes by course, with course rails, a course jump row and project-sized cards", async () => {
    const { doc } = await renderRoute(FILE);
    const groups = doc.querySelector("[data-groups]") as HTMLElement;
    const sorts = JSON.parse(doc.querySelector("[data-list]")?.getAttribute("data-sorts") ?? "[]");
    expect(sorts.map((x: { name: string }) => x.name)).toEqual(["new", "az", "course"]);
    expect(Object.values(sorts[2].names)).toEqual(expect.arrayContaining(COURSES));
    expect(doc.querySelector("#sort option[selected]")?.textContent?.trim()).toBe("By course");
    const heads = [...groups.querySelectorAll(".rail-y")].map((h) => h.textContent);
    expect(heads).toEqual(COURSES);
    expect(doc.querySelector("[data-list] .tl-row nav.jump")?.getAttribute("aria-label")).toBe(
      "Jump to",
    );
    const jumps = [...doc.querySelectorAll("[data-list] .jump [data-jump]")].map((a) =>
      a.textContent?.trim(),
    );
    expect(jumps).toEqual(COURSES);
    expect(doc.querySelector("[data-count]")?.textContent?.trim()).toBe(
      `${recipes.length} recipes, by course`,
    );
    expect(doc.querySelectorAll("[data-list] .view--priority .gc")).toHaveLength(recipes.length);
    expect(doc.querySelectorAll("[data-list] .gc .ck-add--round")).toHaveLength(recipes.length);
    const params = new Set(
      [...doc.querySelectorAll("[data-filters] [data-param]")].map((a) =>
        a.getAttribute("data-param"),
      ),
    );
    expect(params.has("course")).toBe(true);
  });

  test("Mains shows its groups as smaller headings on the rail, each over its own rows", async () => {
    const { doc } = await renderRoute(FILE);
    const mains = doc.querySelector("#g-mains") as HTMLElement;
    expect(mains.classList.contains("rail--subs")).toBe(true);
    const parts = [...mains.querySelectorAll(":scope > [data-part]")];
    const heads = parts.map((p) => p.querySelector(".rail-s")?.textContent ?? null);
    // A main with no group comes first, under no heading.
    expect(heads).toEqual([
      null,
      "Chicken",
      "Beef",
      "Turkey",
      "Pork",
      "Pasta",
      "Vegetarian",
      "Flatbreads",
    ]);
    for (const [i, p] of parts.entries())
      for (const li of p.querySelectorAll("[data-item]"))
        expect(li.getAttribute("data-sub")).toBe(heads[i]);
    // Only Mains and Sides have groups, so only they have sub-headings.
    const subs = [...doc.querySelectorAll("[data-groups] > .rail--subs")].map((r) => r.id);
    expect(subs).toEqual(["g-mains", "g-sides"]);
  });
});
