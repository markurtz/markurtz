// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The tabbed sections: each one's tabs and counts, and which pages switch in place.
import { describe, expect, test } from "vitest";
import { content, labProjects, recipes } from "../../../src/lib/content";
import { postsIn } from "../../../src/lib/items";
import { isTabbed, tabsOf } from "../../../src/lib/tabs";

describe("tabsOf", { tags: ["sanity"] }, () => {
  test("Professional leads with its own page, then its three lists with their counts", () => {
    const { lead, tabs } = tabsOf("professional");
    expect(lead?.path).toBe("professional/");
    expect(lead?.count).toBeUndefined();
    expect(tabs.map((t) => [t.path, t.count])).toEqual([
      ["professional/software/", content.software.length],
      ["professional/research/", content.research.length],
      ["professional/speaking/", content.talks.length],
    ]);
  });

  test("Lab's lists are equals, with no lead", () => {
    const { lead, tabs } = tabsOf("lab");
    expect(lead).toBeUndefined();
    expect(tabs.map((t) => t.count)).toEqual([labProjects().length, recipes.length, 0]);
  });

  test("Studio's two views have no counts; Blog's three lists count their posts", () => {
    expect(tabsOf("studio").tabs.map((t) => [t.path, t.count])).toEqual([
      ["studio/", undefined],
      ["studio/map/", undefined],
    ]);
    const blog = tabsOf("blog").tabs;
    expect(blog.map((t) => t.path)).toEqual(["blog/", "blog/explainers/", "blog/notes/"]);
    expect(blog[0]?.count).toBe(postsIn("posts").length);
    expect(blog.map((t) => t.icon)).toEqual(["blog", "explainers", "notes"]);
  });
});

describe("isTabbed", { tags: ["sanity"] }, () => {
  test("every tab's page switches in place; other pages do not", () => {
    for (const s of ["professional", "lab", "studio", "blog"] as const)
      for (const t of tabsOf(s).tabs) expect(isTabbed(t.path)).toBe(true);
    expect(isTabbed("professional/")).toBe(true);
    expect(isTabbed("toolkit/")).toBe(false);
    expect(isTabbed("lab/projects/coffee-table/")).toBe(false);
  });
});
