// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One amount, as written, with what the scale and units script reads; a fixed one says so.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("CookAmount", { tags: ["sanity"] }, () => {
  test("shows the amount and carries its number, unit and place for scaling", async () => {
    const amt = (await mountSample("CookAmount.astro")).querySelector(".amt") as HTMLElement;
    expect(amt.textContent?.trim()).toBe("2 cups");
    expect({ ...amt.dataset }).toEqual({ from: "2", unit: "cup", ing: "0" });
    expect(amt.classList.contains("amt--step")).toBe(false);
  });

  test("a range, a fixed amount and one in a step's words", async () => {
    const amt = (
      await mountSample("CookAmount.astro", {
        amount: { from: 4, to: 6, unit: "", fixed: true },
        ing: 3,
        step: true,
      })
    ).querySelector(".amt") as HTMLElement;
    expect(amt.className).toBe("amt amt--step");
    expect({ ...amt.dataset }).toEqual({ from: "4", to: "6", unit: "", fixed: "", ing: "3" });
  });
});
