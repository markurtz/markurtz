// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's Projects: the root tabs above the list, one card per project, and what's coming.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { labProjects } from "../../../../../src/lib/items";

const FILE = "lab/projects/index.astro";

describe("lab/projects/index.astro", { tags: ["sanity"] }, () => {
  test("the root tabs sit above the list, apart from its filters, with Projects current", async () => {
    const { doc } = await renderRoute(FILE);
    const tabs = doc.querySelector("nav.root-tabs") as HTMLElement;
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

  test("has no toolkit button, and a coming-soon placeholder has no link", async () => {
    const { doc, body } = await renderRoute(FILE);
    expect(doc.querySelector(".actions")).toBeNull();
    expect(body).not.toContain("See my toolkit");
    expect(body).toContain("MAV Grid");
    expect(body).not.toMatch(/<a[^>]*>\s*MAV Grid/);
  });
});
