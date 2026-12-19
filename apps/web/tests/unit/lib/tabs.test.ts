// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The tabbed sections: each one's tabs, counts and drawings, and which pages switch in place.
import { describe, expect, test } from "vitest";
import { CARD_ART } from "../../../src/lib/card-art";
import { POST_ART } from "../../../src/lib/cards";
import { content, labProjects, recipes } from "../../../src/lib/content";
import { RECIPE_ART, postsIn } from "../../../src/lib/items";
import { TABBED, isTabbed, tabsOf } from "../../../src/lib/tabs";

describe("tabsOf", { tags: ["sanity"] }, () => {
  test("Professional leads with its own page, then its three lists with their counts", () => {
    const { lead, tabs, art } = tabsOf("professional");
    expect(lead?.path).toBe("professional/");
    expect(lead?.count).toBeUndefined();
    expect(tabs.map((t) => [t.path, t.count])).toEqual([
      ["professional/software/", content.software.length],
      ["professional/research/", content.research.length],
      ["professional/speaking/", content.talks.length],
    ]);
    expect(art).toEqual([
      "professional",
      "software",
      "research",
      "speaking",
      ...POST_ART,
      ...CARD_ART.talk,
    ]);
  });

  test("Lab's lists are equals, with no lead; its drawings include the recipe cards'", () => {
    const { lead, tabs, art } = tabsOf("lab");
    expect(lead).toBeUndefined();
    expect(tabs.map((t) => t.count)).toEqual([labProjects().length, recipes.length, 0]);
    for (const k of Object.values(RECIPE_ART).flat()) expect(art).toContain(k);
    for (const k of [...CARD_ART.woodworking, ...CARD_ART["3d-printing"], ...CARD_ART.electronics])
      expect(art).toContain(k);
  });

  test("Studio's two views have no counts; Blog's three lists count their posts", () => {
    expect(tabsOf("studio").tabs.map((t) => [t.path, t.count])).toEqual([
      ["studio/", undefined],
      ["studio/map/", undefined],
    ]);
    expect(tabsOf("studio").art).toEqual(["studio"]);
    const blog = tabsOf("blog").tabs;
    expect(blog.map((t) => t.path)).toEqual(["blog/", "blog/explainers/", "blog/notes/"]);
    expect(blog[0]?.count).toBe(postsIn("posts").length);
    expect(blog.map((t) => t.icon)).toEqual(["blog", "explainers", "notes"]);
  });
});

describe("isTabbed", { tags: ["sanity"] }, () => {
  test("every tab's page switches in place; other pages do not", () => {
    for (const s of TABBED) for (const t of tabsOf(s).tabs) expect(isTabbed(t.path)).toBe(true);
    expect(isTabbed("professional/")).toBe(true);
    expect(isTabbed("toolkit/")).toBe(false);
    expect(isTabbed("lab/projects/coffee-table/")).toBe(false);
  });
});
