// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's map: only for albums with places, with the Photos/Map switch, a pin for each of its
// places and the list of them.
import { describe, expect, test } from "vitest";
import { render, routesOf, type Route } from "../../../../../helpers/pages";
import { withPlaces } from "../../../../../helpers/places";

const FILE = "studio/albums/[slug]/map.astro";

describe("studio/albums/[slug]/map.astro", { tags: ["sanity"] }, () => {
  test("only albums with places get a map", async () => {
    expect(await routesOf(FILE)).toEqual([]);
    withPlaces();
    expect((await routesOf(FILE)).map((r) => r.params["slug"]).toSorted()).toEqual([
      "italy-2023",
      "jordan-2026",
    ]);
  });

  test("an album's map pins its places and switches back to its photos", async () => {
    withPlaces();
    const route = (await routesOf(FILE)).find((r) => r.params["slug"] === "italy-2023") as Route;
    const { doc } = await render(route);
    const links = [...doc.querySelectorAll(".view-switch a")];
    expect(links.map((a) => [a.textContent?.trim(), a.getAttribute("aria-current")])).toEqual([
      ["Photos", null],
      ["Map", "page"],
    ]);
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(2);
    expect(doc.querySelectorAll(".place")).toHaveLength(2);
    expect(doc.querySelector(".ph-up")?.getAttribute("href")).toMatch(
      /studio\/albums\/italy-2023\/$/,
    );
  });
});
