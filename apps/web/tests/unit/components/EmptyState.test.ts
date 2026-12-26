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
    // It shows at 40 px, so it is the large drawing, in the page; the link's arrow is the small one.
    const [large, arrow] = [...box.querySelectorAll("svg")];
    expect(large?.getAttribute("width")).toBe("48");
    expect(large?.querySelector("use")).toBeNull();
    expect(arrow?.querySelector("use")).not.toBeNull();
  });

  test("with no icon or link it is the line alone", async () => {
    const box = (
      await mountSample("EmptyState.astro", { icon: undefined, link: undefined })
    ).querySelector(".empty-state") as HTMLElement;
    expect(box.querySelector("svg")).toBeNull();
    expect(box.querySelector("a")).toBeNull();
  });
});
