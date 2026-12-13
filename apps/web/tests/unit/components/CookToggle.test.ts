// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Add to cook button: hidden until the script runs, round on a card, with words on a page.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("CookToggle", { tags: ["sanity"] }, () => {
  test("on a card it is a round button named for its recipe, off and hidden", async () => {
    const b = (await mountSample("CookToggle.astro")).querySelector("button");
    expect(b?.dataset["ckAdd"]).toBe("chimichurri");
    expect(b?.classList.contains("ck-add--round")).toBe(true);
    expect(b?.getAttribute("aria-pressed")).toBe("false");
    expect(b?.getAttribute("aria-label")).toContain("Chimichurri");
    expect(b?.hidden).toBe(true);
  });

  test("on a page it says what it does", async () => {
    const b = (await mountSample("CookToggle.astro", { round: false })).querySelector("button");
    expect(b?.classList.contains("ck-add--round")).toBe(false);
    expect(b?.textContent?.trim().length).toBeGreaterThan(0);
  });
});
