// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Accessibility: the statement from src/content/accessibility.yaml.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "accessibility.astro";

describe("accessibility.astro", { tags: ["sanity"] }, () => {
  test("renders its statement", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("main h1")).not.toBeNull();
    expect(doc.querySelectorAll("main section").length).toBeGreaterThan(0);
  });
});
