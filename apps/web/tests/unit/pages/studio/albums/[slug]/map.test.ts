// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's map: only for albums with places, with the Photos/Map switch, a pin for each of its
// places and the list of them.
import { describe, expect, test } from "vitest";
import { content } from "../../../../../../src/lib/content";
import { placesOf } from "../../../../../../src/lib/places";
import { renderRoute, routesOf } from "../../../../../helpers/pages";

const FILE = "studio/albums/[slug]/map.astro";

describe("studio/albums/[slug]/map.astro", { tags: ["sanity"] }, () => {
  test("only albums with places get a map", async () => {
    const slugs = (await routesOf(FILE)).map((r) => r.params["slug"]);
    expect(slugs).toEqual(content.studio.filter((w) => placesOf(w).length > 0).map((w) => w.slug));
    expect(slugs).not.toContain("jetblue-25-for-25");
  });

  test("an album's map pins its places and switches back to its photos", async () => {
    const w =
      content.studio.find((s) => s.slug === "italy-2023") ??
      content.studio.find((s) => placesOf(s).length > 1);
    const { doc } = await renderRoute(FILE, { slug: w?.slug ?? "" });
    const links = [...doc.querySelectorAll(".view-switch a")];
    expect(links.map((a) => [a.textContent?.trim(), a.getAttribute("aria-current")])).toEqual([
      ["Photos", null],
      ["Map", "page"],
    ]);
    const here = placesOf(w as (typeof content.studio)[number]);
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(here.length);
    expect(doc.querySelectorAll(".place")).toHaveLength(here.length);
    expect(doc.querySelector(".ph-up")?.textContent?.trim()).toBe(w?.title);
  });
});
