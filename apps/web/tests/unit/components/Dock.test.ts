// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dock's shell: hidden until its script shows it, a bar and a closed sheet, named for screen
// readers and for its script.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("Dock", { tags: ["sanity"] }, () => {
  test("a hidden region with the bar's slot and a closed sheet", async () => {
    const dock = (await mountSample("Dock.astro")).querySelector("[data-dock]") as HTMLElement;
    expect(dock.dataset["dock"]).toBe("pick");
    expect(dock.hidden).toBe(true);
    expect(dock.getAttribute("aria-label")).toBe("Picked");
    expect(dock.querySelector(".dock-bar")?.textContent?.trim()).toBe("3 picked");
    const sheet = dock.querySelector("[data-dock-sheet]") as HTMLElement;
    expect(sheet.id).toBe("dock-pick-sheet");
    expect(sheet.hidden).toBe(true);
    expect(sheet.textContent?.trim()).toBe("Everything picked");
  });
});
