// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's Projects: the tab band above the list, one card per project, and what's coming.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { labels, labProjects, pageCopy } from "../../../../../src/lib/content";

const FILE = "lab/projects/index.astro";

describe("lab/projects/index.astro", { tags: ["sanity"] }, () => {
  test("the tab band sit above the list, apart from its filters, with Projects current", async () => {
    const { doc } = await renderRoute(FILE);
    const tabs = doc.querySelector("nav.tab-band") as HTMLElement;
    expect(tabs.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
      "../../lab/projects/",
    );
    expect(tabs.closest("[data-list]")).toBeNull();
    expect(tabs.querySelector(".seg")).toBeNull();
    const list = doc.querySelector("[data-list]") as HTMLElement;
    expect(tabs.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("lists every project once, each linking its one page", async () => {
    const { doc } = await renderRoute(FILE);
    const hrefs = [...doc.querySelectorAll("[data-list] a")].map((a) => a.getAttribute("href"));
    for (const w of labProjects()) expect(hrefs).toContain(`../../lab/projects/${w.slug}/`);
    expect(hrefs.some((h) => h?.includes("workshop"))).toBe(false);
  });

  test("carries the dock, so a build in progress stays within reach from the list", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("[data-dock-add]")?.getAttribute("data-projects")).toMatch(
      /lab\/projects\/$/,
    );
    expect(doc.querySelector("[data-dock-panels]")).not.toBeNull();
  });

  test("has no toolkit button, and no separate row of what's coming after the list", async () => {
    const { doc, body } = await renderRoute(FILE);
    expect(doc.querySelector(".actions")).toBeNull();
    expect(body).not.toContain("See my toolkit");
    // What's still being made leads the list, as In the works, instead of a row of its own.
    expect(doc.querySelector("#soon-h")).toBeNull();
  });

  test("the Status filter offers every badge a project can carry, and no other", () => {
    const offered = (pageCopy("projects").rows?.["filters"] ?? []).flatMap((row) =>
      row[0] === "status" ? [row[1]] : [],
    );
    expect(offered.toSorted()).toEqual(labels.projects.badge.toSorted());
  });
});
