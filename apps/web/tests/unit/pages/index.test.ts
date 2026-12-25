// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Home: the Person data, the stats, the featured cards and the rows of work.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "index.astro";

describe("index.astro", { tags: ["sanity"] }, () => {
  test("is the website page with Person data, and shows its rows", async () => {
    const { head, doc } = await renderRoute(FILE);
    expect(head).toContain('<meta property="og:type" content="website">');
    expect(head).toContain('"@type":"Person"');
    expect(doc.querySelectorAll(".hm-row").length).toBeGreaterThan(2);
    expect(doc.querySelectorAll(".hm-c").length).toBeGreaterThan(8);
  });

  test("each door says Explore", async () => {
    const { doc } = await renderRoute(FILE);
    const doors = [...doc.querySelectorAll(".door-go")].map((d) => d.textContent?.trim());
    expect(doors.length).toBeGreaterThan(0);
    expect(doors.every((d) => d === "Explore")).toBe(true);
  });

  test("the Studio row shows Home's three picks, the one with photos first", async () => {
    const { doc } = await renderRoute(FILE);
    const row = doc.querySelector("#captured-on-the-road-h")?.closest("section") as HTMLElement;
    expect(
      [...row.querySelectorAll(".hm-row a[href^='studio/']")].map((a) => a.getAttribute("href")),
    ).toEqual([
      "studio/albums/antarctica/",
      "studio/albums/eclipse-cruise-2026/",
      "studio/albums/egypt-2026/",
    ]);
  });
});
