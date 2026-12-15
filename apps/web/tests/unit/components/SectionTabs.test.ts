// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A tabbed section's band, built from its tab set, with the page showing marked.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { tabsOf } from "../../../src/lib/tabs";

describe("SectionTabs", { tags: ["sanity"] }, () => {
  test("shows Lab's lists with Recipes current, naming the drawings Lab's pages show", async () => {
    const nav = (await mountSample("SectionTabs.astro")).querySelector(
      "nav.tab-band",
    ) as HTMLElement;
    expect(nav.getAttribute("aria-label")).toBe("Lab");
    expect([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "../../lab/projects/",
      "../../lab/recipes/",
      "../../lab/experiments/",
    ]);
    expect(nav.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
      "../../lab/recipes/",
    );
    expect(nav.dataset["tabArt"]).toBe(tabsOf("lab").art.join(" "));
  });
});
