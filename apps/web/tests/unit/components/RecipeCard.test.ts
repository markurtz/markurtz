// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A recipe card: its photo, title and facts line, linking its page.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { recipeFactsLine } from "../../../src/lib/cards";
import { recipes } from "../../../src/lib/content";

describe("RecipeCard", { tags: ["sanity"] }, () => {
  const r = recipes[0];

  test("links the recipe's page and shows its title and facts", async () => {
    const body = await mountSample("RecipeCard.astro");
    expect(body.querySelector("a")?.getAttribute("href")).toBe(`lab/recipes/${r?.slug}/`);
    expect(body.textContent).toContain(r?.title);
    expect(body.textContent).toContain(r && recipeFactsLine(r));
    expect(body.querySelector(`#${r?.slug}`)).not.toBeNull();
  });

  test("without its id it has none", async () => {
    const body = await mountSample("RecipeCard.astro", { withId: false });
    expect(body.querySelector(`#${r?.slug}`)).toBeNull();
  });
});
