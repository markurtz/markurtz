// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Privacy: its prose.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "privacy.astro";

describe("privacy.astro", { tags: ["sanity"] }, () => {
  test("shows its prose", async () => {
    expect((await renderRoute(FILE)).doc.querySelectorAll("main p").length).toBeGreaterThan(1);
  });
});
