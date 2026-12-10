// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// About: its prose from content/pages/en/about.md.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../support/pages";

const FILE = "about.astro";

describe("about.astro", { tags: ["sanity"] }, () => {
  test("shows its prose", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll("main p").length).toBeGreaterThan(1);
  });
});
