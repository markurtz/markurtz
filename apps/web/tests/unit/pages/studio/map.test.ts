// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's map: the Timeline/Map switch with Map current, the line counting albums and countries,
// the world map with a pin per place, and the list of every place.
import { describe, expect, test } from "vitest";
import { countriesOf } from "../../../../src/lib/places";
import { renderRoute } from "../../../helpers/pages";

describe("studio/map.astro", { tags: ["sanity"] }, () => {
  test("shows the switch, the count, the map and every place", async () => {
    const { doc } = await renderRoute("studio/map.astro");
    const current = doc.querySelector(".view-switch [aria-current=page]");
    expect(current?.textContent?.trim()).toBe("Map");
    const countries = countriesOf();
    expect(doc.querySelector(".count")?.textContent).toContain(`${countries.length} countries`);
    const pins = countries.reduce((n, c) => n + c.places.length, 0);
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(pins);
    expect(doc.querySelector("#places-h")?.textContent?.trim()).toBe("Every place");
  });
});
