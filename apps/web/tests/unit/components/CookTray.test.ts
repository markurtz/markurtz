// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The cooking tray: hidden until a recipe is picked, it knows every recipe and links to the cook page.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("CookTray", { tags: ["sanity"] }, () => {
  test("starts hidden, knows every recipe and links to cooking them together", async () => {
    const tray = (await mountSample("CookTray.astro")).querySelector<HTMLElement>("[data-ck-tray]");
    expect(tray?.hidden).toBe(true);
    const known = JSON.parse(tray?.dataset["recipes"] ?? "{}") as Record<string, unknown>;
    expect(Object.keys(known).length).toBeGreaterThan(0);
    expect(tray?.querySelector("a.btn")?.getAttribute("href")).toContain("lab/recipes/cook/");
  });
});
