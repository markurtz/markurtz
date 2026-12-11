// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Uses: the gear list from content/uses.yaml.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "uses.astro";

describe("uses.astro", { tags: ["sanity"] }, () => {
  test("lists the gear", async () => {
    expect((await renderRoute(FILE)).doc.querySelectorAll("main li").length).toBeGreaterThan(3);
  });

  test("writes Apple's system as macOS", async () => {
    const text = (await renderRoute(FILE)).doc.querySelector("main")?.textContent ?? "";
    expect(text).toContain("macOS");
    expect(text).not.toMatch(/MacOS/);
  });
});
