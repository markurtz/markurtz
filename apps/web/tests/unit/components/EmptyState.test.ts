// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What an empty list shows: the icon, one line and a way onward, or just the line.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("EmptyState", { tags: ["sanity"] }, () => {
  test("shows the icon, the line and the link onward", async () => {
    const box = (await mountSample("EmptyState.astro")).querySelector(
      ".empty-state",
    ) as HTMLElement;
    expect(box.querySelector(".empty-state-h")?.textContent).toBe("No notes posted right now.");
    const a = box.querySelector("a.empty-state-a") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("blog/");
    expect(a.textContent?.trim()).toBe("See my posts");
    expect(box.querySelectorAll("svg")).toHaveLength(2);
  });

  test("with no icon or link it is the line alone", async () => {
    const box = (
      await mountSample("EmptyState.astro", { icon: undefined, link: undefined })
    ).querySelector(".empty-state") as HTMLElement;
    expect(box.querySelector("svg")).toBeNull();
    expect(box.querySelector("a")).toBeNull();
  });
});
