// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's map: the Timeline/Map switch with Map current, the line counting albums and countries,
// the world map with a pin per place and the list of every place; with no places yet, a line
// saying so.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { withPlaces } from "../../../helpers/places";

describe("studio/map.astro", { tags: ["sanity"] }, () => {
  test("shows Studio's tabs, the count, the map and every place, and no page-top button", async () => {
    withPlaces();
    const { doc } = await renderRoute("studio/map.astro");
    const current = doc.querySelector(".tab-band [aria-current=page]");
    expect(current?.textContent?.trim()).toBe("Map");
    expect(doc.querySelector("header.ph .btn")).toBeNull();
    expect(doc.querySelector(".count")?.textContent).toContain("2 albums in 2 countries");
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(3);
    expect(doc.querySelector("#places-h")?.textContent?.trim()).toBe("Every place");
  });

  test("with no places yet, says so and points to the timeline", async () => {
    const { doc } = await renderRoute("studio/map.astro");
    expect(doc.querySelector("[data-map]")).toBeNull();
    expect(doc.querySelector(".empty-state-h")?.textContent).toContain("No places on the map yet");
    expect(doc.querySelector(".empty-state-a")?.getAttribute("href")).toMatch(/studio\/$/);
  });
});
