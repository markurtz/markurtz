// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A recipe's page: one per recipe, with its ingredients and its steps; its intro from its page
// document, and a Photos tab once its record has more than its cover.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { renderRoute, routesOf } from "../../../../helpers/pages";
import { recipes, type Recipe } from "../../../../../src/lib/content";
import { withSampleRecord } from "../../../../helpers/page-sample";

const FILE = "lab/recipes/[slug].astro";

/** The recipes a recipe's page shows under More recipes, by slug. */
const shown = async (slug: string): Promise<string[]> => {
  const { doc } = await renderRoute(FILE, { slug });
  const more = doc.querySelector("#more-h")?.closest("section") as HTMLElement;
  return [...more.querySelectorAll(".hm-row a[href*='lab/recipes/']")]
    .map((a) => a.getAttribute("href")?.replace(/^.*lab\/recipes\/([^/]*)\/?$/, "$1") ?? "")
    .filter(Boolean);
};

describe("lab/recipes/[slug].astro", { tags: ["sanity"] }, () => {
  test("More recipes are the ones that go with this one, so two recipes don't show the same three", async () => {
    const lists = await Promise.all(recipes.slice(0, 8).map((r) => shown(r.slug)));
    expect(lists.every((list, at) => !list.includes(recipes[at]?.slug ?? ""))).toBe(true);
    expect(new Set(lists.map((list) => list.join(" "))).size).toBeGreaterThan(1);
    // A recipe's first is one that shares a tag or its course, where any does.
    const [first] = recipes;
    const alike = recipes.filter(
      (o) =>
        o !== first &&
        (o.course === first?.course || o.tags.some((tag) => first?.tags.includes(tag))),
    );
    expect(alike.map((o) => o.slug)).toContain(lists[0]?.[0]);
  });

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

  // Last in the file: it loads the page afresh with a stand-in Toolkit.
  test("a tool Toolkit shows links there, in the tools line and in the steps; the rest stay words", async () => {
    vi.resetModules();
    vi.doMock("../../../../../src/lib/gear", async (actual) => {
      const gear = await actual<typeof import("../../../../../src/lib/gear")>();
      return {
        ...gear,
        // Toolkit holds the pastry cutter for this test, and none of the recipe's other tools.
        gearNamed: (name: string) =>
          name === "pastry cutter" ? { ...gear.gearNamed("EOS R8"), id: "cutter" } : undefined,
      };
    });
    onTestFinished(() => {
      vi.doUnmock("../../../../../src/lib/gear");
      vi.resetModules();
    });
    const { doc } = await renderRoute(FILE, { slug: "biscuits" });
    const line = [...doc.querySelectorAll(".rc-tools a")];
    expect(line.map((a) => a.textContent)).toEqual(["pastry cutter"]);
    expect(line[0]?.getAttribute("href")).toMatch(/toolkit\/\?for=lab\/recipes\/biscuits#cutter$/);
    expect(doc.querySelector(".rc-tools")?.textContent).toContain("large bowl");
    const inStep = [...doc.querySelectorAll(".rc-step a")].find(
      (a) => a.textContent === "pastry cutter",
    );
    expect(inStep?.getAttribute("href")).toBe(line[0]?.getAttribute("href"));
  });
});
