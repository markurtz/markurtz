// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The tab band: a section's own page first and set apart, then its lists with their counts, the
// page showing marked current, and the drawings its pages show named for the art to load.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("TabBand", { tags: ["sanity"] }, () => {
  test("leads with the section's own page, then each list with its count", async () => {
    const nav = (await mountSample("TabBand.astro")).querySelector("nav.tab-band") as HTMLElement;
    expect(nav.getAttribute("aria-label")).toBe("Professional");
    expect(nav.hasAttribute("data-tabs")).toBe(true);
    expect(nav.hasAttribute("data-tab-art")).toBe(false);
    const items = [...nav.querySelectorAll("li")];
    expect(items.map((li) => li.className)).toEqual(["tab-lead", "", ""]);
    const links = [...nav.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "../../professional/",
      "../../professional/software/",
      "../../professional/research/",
    ]);
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual([null, "page", null]);
    expect(links.map((a) => a.querySelector("i")?.textContent ?? null)).toEqual([null, "11", null]);
    expect(links.every((a) => a.querySelector("svg"))).toBe(true);
  });

  test("without a lead every tab is a list, and the drawings it names are listed", async () => {
    const nav = (
      await mountSample(
        "TabBand.astro",
        {
          label: "Studio",
          lead: undefined,
          tabs: [
            { label: "Timeline", icon: "timeline", path: "studio/" },
            { label: "Map", icon: "map", path: "studio/map/" },
          ],
          art: ["studio"],
        },
        "studio/",
      )
    ).querySelector("nav") as HTMLElement;
    expect(nav.querySelector(".tab-lead")).toBeNull();
    expect(nav.dataset["tabArt"]).toBe("studio");
    expect(nav.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe("Timeline");
  });
});
