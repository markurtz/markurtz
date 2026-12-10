// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Workshop (pages map row 6): a coming-soon placeholder has no link.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../support/pages";

const FILE = "workshop/index.astro";

describe("workshop/index.astro", { tags: ["sanity"] }, () => {
  test("a coming-soon placeholder has no link", async () => {
    const { body } = await renderRoute(FILE);
    expect(body).toContain("MAV Grid");
    expect(body).not.toMatch(/<a[^>]*>\s*MAV Grid/);
  });
});
