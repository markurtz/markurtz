// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Cooking several recipes at once: every recipe's data on the page for the script, a note for
// readers without it, and nothing for search engines or the site map.
import { afterEach, describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";
import { recipes } from "../../../../../src/lib/content";
import { publicPaths } from "../../../../../src/lib/routes";
import { SET_KEY, initCookTogether, type CookRecipe } from "../../../../../src/scripts/cook";

const FILE = "lab/recipes/cook.astro";
const t = useTranslations();

afterEach(() => {
  localStorage.clear();
});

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
      const link = [...doc.querySelectorAll<HTMLAnchorElement>("[data-ck-link]")].find(
        (a) => a.dataset["ckLink"] === r.slug,
      );
      expect(link?.textContent?.trim()).toBe(own?.title);
      expect(link?.getAttribute("href")).toMatch(new RegExp(`^(\\.\\./)+lab/recipes/${r.slug}/$`));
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

  test("with its script, shows a recipe picked on its page in place of the note", async () => {
    const r = recipes[0];
    if (!r) throw new Error("no recipes");
    localStorage.setItem(SET_KEY, JSON.stringify([r.slug]));
    document.body.innerHTML = (await renderRoute(FILE)).doc.body.innerHTML;
    initCookTogether();
    expect(document.querySelector("[data-ck-nojs]")?.hasAttribute("hidden")).toBe(true);
    expect(document.querySelector("[data-ck-multi]")?.hasAttribute("hidden")).toBe(false);
    expect(document.querySelector("[data-ck-title]")?.textContent).toBe(r.title);
    expect(document.querySelectorAll("[data-ck-shop] li").length).toBeGreaterThan(0);
  });

  test("is noindex and stays out of the site map", async () => {
    const { head } = await renderRoute(FILE);
    expect(head).toContain('<meta name="robots" content="noindex">');
    expect(publicPaths()).not.toContain("lab/recipes/cook/");
  });
});
