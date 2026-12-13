// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's Recipes: the root tabs above the list, then every recipe in Projects' and Studio's timeline,
// grouped by year with course as a filter.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { recipes } from "../../../../../src/lib/content";

const FILE = "lab/recipes/index.astro";

describe("lab/recipes/index.astro", { tags: ["sanity"] }, () => {
  test("the root tabs sit above the list, apart from its course filters, with Recipes current", async () => {
    const { doc } = await renderRoute(FILE);
    const tabs = doc.querySelector("nav.root-tabs") as HTMLElement;
    expect(tabs.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
      "../../lab/recipes/",
    );
    expect(tabs.closest("[data-list]")).toBeNull();
    expect(doc.querySelector("[data-list] .seg")).not.toBeNull();
  });

  test("lists every recipe, linking its page, with no toolkit button", async () => {
    const { doc, body } = await renderRoute(FILE);
    const hrefs = [...doc.querySelectorAll("[data-list] a")].map((a) => a.getAttribute("href"));
    for (const r of recipes) expect(hrefs).toContain(`../../lab/recipes/${r.slug}/`);
    expect(doc.querySelector(".actions")).toBeNull();
    expect(body).not.toContain("See my toolkit");
  });

  test("lays the recipes out like Projects: year rails, a year jump bar and project-sized cards", async () => {
    const { doc } = await renderRoute(FILE);
    const groups = doc.querySelector("[data-ptl]") as HTMLElement;
    expect(groups.hasAttribute("data-names")).toBe(false);
    const years = new Set(recipes.map((r) => r.year));
    const newest = Math.max(...years);
    expect(groups.querySelector(`#y-${newest}`)).not.toBeNull();
    expect(doc.querySelector("[data-list] .tl-row nav.jump")?.getAttribute("aria-label")).toBe(
      "Jump to a year",
    );
    expect(doc.querySelector("#year")?.closest(".select")?.hasAttribute("hidden")).toBe(false);
    expect(doc.querySelector(".gc--recipe")).toBeNull();
    expect(doc.querySelectorAll("[data-list] .view--priority .gc")).toHaveLength(recipes.length);
    expect(doc.querySelectorAll("[data-list] .gc .ck-add--round")).toHaveLength(recipes.length);
    const filters = [...doc.querySelectorAll("[data-list] .seg [data-param]")];
    expect(filters.every((a) => a.getAttribute("data-param") === "course")).toBe(true);
  });
});
