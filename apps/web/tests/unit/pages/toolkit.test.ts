// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Toolkit: the gear cards from src/content/toolkit.yaml.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../helpers/pages";
import { pageCopy } from "../../../src/lib/content";

const FILE = "toolkit.astro";

describe("toolkit.astro", { tags: ["sanity"] }, () => {
  test("lists the gear", async () => {
    expect((await renderRoute(FILE)).doc.querySelectorAll("main li").length).toBeGreaterThan(3);
  });

  test("writes Apple's system as macOS", async () => {
    const text = (await renderRoute(FILE)).doc.querySelector("main")?.textContent ?? "";
    expect(text).toContain("macOS");
    expect(text).not.toMatch(/MacOS/);
  });

  test("is called Toolkit, and Studio's button says See my toolkit while Lab's lists have none", async () => {
    expect(pageCopy("toolkit").title).toBe("Toolkit");
    expect(pageCopy("studio").action).toBe("See my toolkit");
    expect(pageCopy("studio").sections?.["kit"]?.more).toBe("See my toolkit");
    for (const list of ["projects", "recipes", "experiments"])
      expect(pageCopy(list).action).toBeUndefined();
  });
});
