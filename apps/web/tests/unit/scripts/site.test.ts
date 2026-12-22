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

  test("a Share menu that fails to load stays hidden, and the page goes on", async () => {
    vi.resetModules();
    vi.doMock("../../../src/scripts/share", () => {
      throw new Error("offline");
    });
    const site = await import("../../../src/scripts/site");
    document.body.innerHTML = `<main><div data-share hidden></div></main>`;
    expect(() => site.initSite()).not.toThrow();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(document.querySelector("[data-share]")?.hasAttribute("hidden")).toBe(true);
    vi.doUnmock("../../../src/scripts/share");
  });

  test("a page with a Download button loads its script, which shows Download all", async () => {
    document.body.innerHTML = `<main><details data-download><summary>Download</summary><a data-dl-file href="a.pdf" download>a</a><a data-dl-file href="b.pdf" download>b</a><button data-dl-all hidden>All</button></details></main>`;
    initSite();
    await vi.waitFor(() =>
      expect(document.querySelector("[data-dl-all]")?.hasAttribute("hidden")).toBe(false),
    );
  });

  test("a Download script that fails to load leaves the list as it is, and the page goes on", async () => {
    vi.resetModules();
    vi.doMock("../../../src/scripts/download", () => {
      throw new Error("offline");
    });
    const site = await import("../../../src/scripts/site");
    document.body.innerHTML = `<main><details data-download><button data-dl-all hidden>All</button></details></main>`;
    expect(() => site.initSite()).not.toThrow();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(document.querySelector("[data-dl-all]")?.hasAttribute("hidden")).toBe(true);
    vi.doUnmock("../../../src/scripts/download");
  });

  test("a page brought in by a tab band sets up its list again", () => {
    document.body.innerHTML = `<main><section data-list data-noun="posts"><p data-count></p></section></main>`;
    initPage();
    expect(document.querySelector("[data-list]")?.hasAttribute("data-enhanced")).toBe(true);
  });
});
