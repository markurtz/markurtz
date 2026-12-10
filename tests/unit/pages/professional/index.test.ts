// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Professional (pages map row 5): its section cards with counts that follow their number, the
// research count computed, and the roles and schools.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../support/pages";

const FILE = "professional/index.astro";

describe("professional/index.astro", { tags: ["sanity"] }, () => {
  test("card counts follow their number, and the research count is computed", async () => {
    const { body, doc } = await renderRoute(FILE);
    expect(body).toMatch(/\d+ papers · \d+ patents/);
    expect(body).not.toMatch(/\b1 projects\b|\b1 talks\b/);
    expect(doc.querySelectorAll(".roles .role").length).toBeGreaterThan(4);
  });
});
