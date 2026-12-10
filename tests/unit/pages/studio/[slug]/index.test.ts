// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// An album's page (pages map row 7): its moment, story, dates and gear, and its description.
import { describe, expect, test } from "vitest";
import { renderRoute, routesOf } from "../../../../support/pages";

const FILE = "studio/[slug]/index.astro";

describe("studio/[slug]/index.astro", { tags: ["sanity"] }, () => {
  test("an album shows its gear and its description", async () => {
    const album = await renderRoute(FILE, { slug: "antarctica" });
    expect(album.body).toContain("Canon EOS R8");
    expect(album.body).not.toContain("[confirm");
    expect(album.head).toMatch(/content="[^"]*: moments from my trip to /);
  });

  test("an album of many trips says so", async () => {
    const { head } = await renderRoute(FILE, { slug: "jetblue-25-for-25" });
    expect(head).toContain("25 for 25: moments from North America, across four countries.");
  });

  test("every album renders", async () => {
    expect((await routesOf(FILE)).length).toBeGreaterThan(10);
  });
});
