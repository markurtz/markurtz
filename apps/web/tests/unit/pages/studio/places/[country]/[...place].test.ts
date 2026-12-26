// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A country's page, one for every country an album's photos were taken in, and a place's page,
// only inside a country with two or more places.
import { describe, expect, test } from "vitest";
import { renderRoute, routesOf } from "../../../../../helpers/pages";
import { withPlaces } from "../../../../../helpers/places";

const FILE = "studio/places/[country]/[...place].astro";

describe("studio/places/[country]/[...place].astro", { tags: ["sanity"] }, () => {
  test("every country has a page, and only places in a country with several", async () => {
    withPlaces();
    const routes = await routesOf(FILE);
    expect(
      routes.map((r) => [r.params["country"], r.params["place"]].filter(Boolean).join("/")),
    ).toEqual(["italy", "italy/naples", "italy/rome", "jordan"]);
  });

  test("a country's page is titled with its name and pins its places", async () => {
    withPlaces();
    const { doc } = await renderRoute(FILE, { country: "italy" });
    expect(doc.querySelector("h1")?.textContent).toContain("Italy");
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(2);
  });

  test("a place's page pins that place and leads back to its country", async () => {
    withPlaces();
    const { doc } = await renderRoute(FILE, { country: "italy", place: "rome" });
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(1);
    expect(doc.querySelector(".ph-up")?.textContent?.trim()).toBe("Italy");
  });

  test("with no places, there are no pages", async () => {
    expect(await routesOf(FILE)).toEqual([]);
  });
});
