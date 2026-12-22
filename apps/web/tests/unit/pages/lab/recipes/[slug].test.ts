// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A recipe's page: one per recipe, with its ingredients and its steps; its intro from its page
// document, and a Photos tab once its record has more than its cover.
import { describe, expect, test } from "vitest";
import { renderRoute, routesOf } from "../../../../helpers/pages";
import { recipes, type Recipe } from "../../../../../src/lib/content";
import { withSampleRecord } from "../../../../helpers/page-sample";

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

  test("no photos past its cover: no tabs, the recipe as it always was", async () => {
    const { doc } = await renderRoute(FILE, { slug: "biscuits" });
    expect(doc.querySelector("[data-detail-tabs]")).toBeNull();
    expect(doc.querySelector("#photos")).toBeNull();
    expect(doc.querySelector("section#recipe")).toBeNull();
    expect(doc.querySelector(".rc-grid")).not.toBeNull();
  });

  test("its intro, and Recipe | Photos tabs when its record has more than its cover", async () => {
    const r = recipes.find((x) => x.slug === "biscuits") as {
      -readonly [K in keyof Recipe]: Recipe[K];
    };
    const layout = r.layout;
    r.layout = { intro: "Flaky, *tall* and quick.", sections: [], blocks: [] };
    try {
      withSampleRecord("lab/recipes/biscuits");
      const { doc } = await renderRoute(FILE, { slug: "biscuits" });
      expect(doc.querySelector(".story em")?.textContent).toBe("tall");
      expect([...doc.querySelectorAll("[data-tab]")].map((a) => a.getAttribute("href"))).toEqual([
        "#recipe",
        "#photos",
      ]);
      expect(doc.querySelector("section#recipe .rc-grid")).not.toBeNull();
      const cells = [...doc.querySelectorAll("#photos [data-cell]")].map(
        (c) => (c as HTMLElement).dataset["cell"],
      );
      expect(cells).toEqual(["i:1", "i:2", "i:3", "i:4", "i:5"]);
    } finally {
      r.layout = layout;
    }
  });
});
