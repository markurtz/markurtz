// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Home (pages map row 4): the Person data, the stats, the featured cards and the rows of work.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../support/pages";

const FILE = "index.astro";

describe("index.astro", { tags: ["sanity"] }, () => {
  test("is the website page with Person data, and shows its rows", async () => {
    const { head, doc } = await renderRoute(FILE);
    expect(head).toContain('<meta property="og:type" content="website">');
    expect(head).toContain('"@type":"Person"');
    expect(doc.querySelectorAll(".hm-row").length).toBeGreaterThan(2);
    expect(doc.querySelectorAll(".hm-c").length).toBeGreaterThan(8);
  });
});
