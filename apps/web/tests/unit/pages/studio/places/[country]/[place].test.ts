// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A place's page: only inside a country with two or more places.
import { describe, expect, test } from "vitest";
import { render, routesOf, type Route } from "../../../../../helpers/pages";
import { withPlaces } from "../../../../../helpers/places";

const FILE = "studio/places/[country]/[place].astro";

describe("studio/places/[country]/[place].astro", { tags: ["sanity"] }, () => {
  test("only places in a country with several get pages", async () => {
    withPlaces();
    const routes = await routesOf(FILE);
    expect(routes.map((r) => `${r.params["country"]}/${r.params["place"]}`)).toEqual([
      "italy/naples",
      "italy/rome",
    ]);
    const { doc } = await render(routes[1] as Route);
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(1);
    expect(doc.querySelector(".ph-up")?.textContent?.trim()).toBe("Italy");
  });
});
