// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Home (pages map row 4): the Person data, the stats, the featured cards and the rows of work.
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

  test("the Studio row leads with an album that has photos", async () => {
    const { doc } = await renderRoute(FILE);
    const row = doc.querySelector("#road-h")?.closest("section") as HTMLElement;
    expect(row.querySelector(".hm-row a[href^='studio/']")?.getAttribute("href")).toBe(
      "studio/antarctica/",
    );
  });
});
