// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The switch between two views of one thing: each view a link, the one showing marked current.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("ViewSwitch", { tags: ["sanity"] }, () => {
  test("links each view and marks the one showing", async () => {
    const nav = (await mountSample("ViewSwitch.astro")).querySelector("nav") as HTMLElement;
    expect(nav.getAttribute("aria-label")).toBe("Travels");
    const links = [...nav.querySelectorAll("a")];
    expect(links.map((a) => [a.textContent?.trim(), a.getAttribute("href")])).toEqual([
      ["Timeline", "studio/"],
      ["Map", "studio/map/"],
    ]);
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual(["page", null]);
  });
});
