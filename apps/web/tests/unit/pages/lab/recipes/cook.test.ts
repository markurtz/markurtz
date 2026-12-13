// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Cooking several recipes at once: every recipe's data on the page for the script, a note for
// readers without it, and nothing for search engines or the site map.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";
import { recipes } from "../../../../../src/lib/content";
import { publicPaths } from "../../../../../src/lib/routes";
import type { CookRecipe } from "../../../../../src/scripts/cook";

const FILE = "lab/recipes/cook.astro";
const t = useTranslations();

describe("lab/recipes/cook.astro", { tags: ["sanity"] }, () => {
  test("carries every recipe's steps and ingredients, with the timers and swaps", async () => {
    const { doc } = await renderRoute(FILE);
    const data = JSON.parse(
      doc.querySelector("[data-ck-data]")?.textContent ?? "[]",
    ) as CookRecipe[];
    expect(data.map((r) => r.slug)).toEqual(recipes.map((r) => r.slug));
    for (const r of data) {
      const own = recipes.find((o) => o.slug === r.slug);
      expect(r.ingredients).toHaveLength(own?.ingredients.length ?? -1);
      expect(r.steps.length).toBeGreaterThan(0);
      expect(r.href).toMatch(new RegExp(`^(\\.\\./)+lab/recipes/${r.slug}/$`));
    }
    expect(data.some((r) => r.steps.some((s) => s.parts.some((p) => p.kind === "timer")))).toBe(
      true,
    );
  });

  test("says what it needs without scripts, and starts with its views hidden", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("[data-ck-nojs]")?.textContent).toContain(t("recipe.cookNoScript"));
    expect(doc.querySelector("[data-ck-nojs]")?.hasAttribute("hidden")).toBe(false);
    expect(doc.querySelector("[data-ck-multi]")?.hasAttribute("hidden")).toBe(true);
    expect(doc.querySelector("[data-ck-empty]")?.hasAttribute("hidden")).toBe(true);
  });

  test("is noindex and stays out of the site map", async () => {
    const { head } = await renderRoute(FILE);
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(publicPaths()).not.toContain("lab/recipes/cook/");
  });
});
