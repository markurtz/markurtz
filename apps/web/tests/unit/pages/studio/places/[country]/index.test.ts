// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A country's page: one for every country an album's photos were taken in.
import { describe, expect, test } from "vitest";
import { render, routesOf, type Route } from "../../../../../helpers/pages";
import { withPlaces } from "../../../../../helpers/places";

const FILE = "studio/places/[country]/index.astro";

describe("studio/places/[country]/index.astro", { tags: ["sanity"] }, () => {
  test("every country has a page, titled with its name", async () => {
    withPlaces();
    const routes = await routesOf(FILE);
    expect(routes.map((r) => r.params["country"])).toEqual(["italy", "jordan"]);
    const { doc } = await render(routes[0] as Route);
    expect(doc.querySelector("h1")?.textContent).toContain("Italy");
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(2);
  });

  test("with no places, there are no country pages", async () => {
    expect(await routesOf(FILE)).toEqual([]);
  });
});
