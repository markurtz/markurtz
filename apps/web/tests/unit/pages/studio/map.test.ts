// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's map: the Timeline/Map switch with Map current, the line counting albums and countries,
// the world map with a pin per place, the regions with photos shaded, and the list of every place;
// with no places yet, the plain world and a line saying so.
import { describe, expect, test } from "vitest";
import { content, type Work } from "../../../../src/lib/content";
import { renderRoute } from "../../../helpers/pages";
import { withPlaces } from "../../../helpers/places";

/** One of the site's own albums. */
const album = (slug: string): Work => content.studio.find((s) => s.slug === slug) as Work;

describe("studio/map.astro", { tags: ["sanity"] }, () => {
  test("shows Studio's tabs, the count, the map and every place, and no page-top button", async () => {
    withPlaces();
    const { doc } = await renderRoute("studio/map.astro");
    const current = doc.querySelector(".tab-band [aria-current=page]");
    expect(current?.textContent?.trim()).toBe("Map");
    expect(doc.querySelector("header.ph .btn")).toBeNull();
    expect(doc.querySelector(".count")?.textContent).toContain("from 2 albums in 2 countries");
    expect(doc.querySelector(".count")?.textContent).toMatch(
      /^\s*0 of my [\d,]+ photos? ha(ve|s) a place/,
    );
    expect(doc.querySelectorAll(".smap-r").length).toBeGreaterThanOrEqual(2);
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(3);
    expect(doc.querySelector("#places-h")?.textContent?.trim()).toBe("Every place");
  });

  test("one album in one country is counted as one of each", async () => {
    withPlaces();
    (album("jordan-2026") as { places?: Work["places"] }).places = undefined;
    (album("italy-2023") as { places?: Work["places"] }).places = album("italy-2023").places?.slice(
      0,
      1,
    );
    const { doc } = await renderRoute("studio/map.astro");
    expect(doc.querySelector(".count")?.textContent).toContain(
      "from 1 album in 1 country or region.",
    );
  });

  test("with no places yet, still draws the world, counts the photos and points to the timeline", async () => {
    const { doc } = await renderRoute("studio/map.astro");
    expect(doc.querySelector("[data-map] .smap-c")).not.toBeNull();
    expect(doc.querySelectorAll(".smap-pin, .smap-r, .skip-map, #places-h")).toHaveLength(0);
    expect(doc.querySelector(".count")?.textContent).toMatch(
      /photos? (have|doesn't have) a place yet|No photos up yet/,
    );
    expect(doc.querySelector(".count a")?.getAttribute("href")).toMatch(/studio\/$/);
  });
});
