// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Uses: the gear list from src/content/uses.yaml.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { pageCopy } from "../../../src/lib/content";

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

  test("is called Toolkit, and the Studio and Workshop buttons say See my toolkit", async () => {
    expect(pageCopy("uses").title).toBe("Toolkit");
    expect(pageCopy("studio").action).toBe("See my toolkit");
    expect(pageCopy("studio").sections?.["kit"]?.more).toBe("See my toolkit");
    expect(pageCopy("workshop").action).toBe("See my toolkit");
  });
});
