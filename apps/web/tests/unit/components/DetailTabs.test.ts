// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The parts of one thing as tabs: each a link to its part, the first selected, a count where given,
// one tab for a thing with one part, and no bar for a thing with none.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("DetailTabs", { tags: ["sanity"] }, () => {
  test("links each part, marks the first, and counts where it helps", async () => {
    const body = await mountSample("DetailTabs.astro");
    expect(body.querySelector("ul")?.getAttribute("aria-label")).toBe("Parts of this project");
    const tabs = [...body.querySelectorAll("[data-tab]")];
    expect(tabs.map((a) => a.getAttribute("href"))).toEqual(["#overview", "#downloads"]);
    expect(tabs.map((a) => a.hasAttribute("data-first"))).toEqual([true, false]);
    expect(tabs.some((a) => a.hasAttribute("aria-selected"))).toBe(false);
    expect(tabs[1]?.querySelector(".dv-tab-n")?.textContent).toBe("2");
    expect(tabs[0]?.querySelector(".dv-tab-n")).toBeNull();
  });

  test("one part still shows its tab; no parts show no bar", async () => {
    const one = await mountSample("DetailTabs.astro", {
      tabs: [{ id: "overview", label: "Overview", icon: "book" }],
    });
    expect([...one.querySelectorAll("[data-tab]")].map((a) => a.getAttribute("href"))).toEqual([
      "#overview",
    ]);
    const none = await mountSample("DetailTabs.astro", { tabs: [] });
    expect(none.querySelector("[data-detail-tabs]")).toBeNull();
  });
});
