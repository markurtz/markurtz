// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A recipe's page: one per recipe, with its ingredients and its steps.
import { describe, expect, test } from "vitest";
import { renderRoute, routesOf } from "../../../../helpers/pages";
import { recipes } from "../../../../../src/lib/content";

const FILE = "lab/recipes/[slug].astro";

describe("lab/recipes/[slug].astro", { tags: ["sanity"] }, () => {
  test("every recipe has one page", async () => {
    const slugs = (await routesOf(FILE)).map((r) => r.params["slug"]);
    expect(slugs.toSorted()).toEqual(recipes.map((r) => r.slug).toSorted());
  });

  test("shows its title, every ingredient and every step", async () => {
    const r = recipes[0];
    if (!r) throw new Error("no recipes");
    const { doc } = await renderRoute(FILE, { slug: r.slug });
    expect(doc.querySelector("h1")?.textContent).toContain(r.title);
    const text = doc.querySelector("main")?.textContent ?? "";
    for (const i of r.ingredients) expect(text).toContain(i.name);
    const steps = r.sections.flatMap((s) => s.steps).length;
    expect(doc.querySelectorAll("main ol li").length).toBeGreaterThanOrEqual(steps);
  });

  test("an ingredient that is another recipe links to it, in the list and in the steps", async () => {
    const { doc } = await renderRoute(FILE, { slug: "sheet-pan-chicken" });
    const links = [...doc.querySelectorAll(".ing-name a")];
    expect(links.map((a) => [a.textContent?.trim(), a.getAttribute("href")])).toEqual([
      ["Chimichurri", "../../../lab/recipes/chimichurri/"],
      ["Chimichurri", "../../../lab/recipes/chimichurri/"],
    ]);
  });
});
