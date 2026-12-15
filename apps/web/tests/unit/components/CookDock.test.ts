// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dock for cooking: a bar with Open, then a sheet with Add another, Clear and Close over the
// recipes' cards, the timers and the shopping list, and the card each recipe gets.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("CookDock", { tags: ["sanity"] }, () => {
  test("Open controls the sheet; the sheet's actions, timers and shopping list are ready", async () => {
    const dock = (await mountSample("CookDock.astro")).querySelector(
      "[data-dock='cook']",
    ) as HTMLElement;
    expect(dock.getAttribute("aria-label")).toBe("Cooking");
    const open = dock.querySelector("[data-dock-open]") as HTMLElement;
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(open.getAttribute("aria-controls")).toBe(dock.querySelector("[data-dock-sheet]")?.id);
    expect(open.textContent?.trim()).toBe("Open");
    const acts = [...dock.querySelectorAll(".dock-acts > *")].map((a) => a.textContent?.trim());
    expect(acts).toEqual(["Add another", "Clear", "Close"]);
    expect(dock.querySelector(".dock-acts a")?.getAttribute("href")).toMatch(/lab\/recipes\/$/);
    expect(dock.querySelector("#dock-timers-h")?.textContent).toBe("Timers");
    expect(dock.querySelector("[data-dock-copy]")?.textContent?.trim()).toBe("Copy list");
    const card = dock.querySelector<HTMLTemplateElement>("[data-dock-panel-tpl]")?.content;
    expect(card?.querySelector("[data-dock-prev]")?.textContent?.trim()).toBe("Back");
    expect(card?.querySelector("[data-dock-next]")?.textContent?.trim()).toBe("Next");
  });
});
