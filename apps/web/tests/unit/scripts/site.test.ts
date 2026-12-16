// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every enhancement runs once, and a page with none of their markup throws nothing; the ones
// inside the page run again for a page a tab band brings in.
import { describe, expect, test, vi } from "vitest";
import { initPage, initSite } from "../../../src/scripts/site";

describe("initSite", { tags: ["smoke"] }, () => {
  test("a page with none of the enhancements' markup throws nothing", () => {
    document.body.innerHTML = "<main><p>Just words.</p></main>";
    expect(() => initSite()).not.toThrow();
  });

  test("a page with a Share menu loads it and shows it", async () => {
    document.body.innerHTML = `<main><div data-share hidden><button class="share-btn" aria-expanded="false">Share</button><div class="share-menu" hidden></div></div></main>`;
    initSite();
    await vi.waitFor(() =>
      expect(document.querySelector("[data-share]")?.hasAttribute("hidden")).toBe(false),
    );
  });

  test("a page brought in by a tab band sets up its list again", () => {
    document.body.innerHTML = `<main><section data-list data-noun="posts"><p data-count></p></section></main>`;
    initPage();
    expect(document.querySelector("[data-list]")?.hasAttribute("data-enhanced")).toBe(true);
  });
});
