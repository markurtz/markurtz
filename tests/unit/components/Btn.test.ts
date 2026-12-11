// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A button link (components map row 10): its icons on either side, its kind, and held marks shown.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("Btn", { tags: ["sanity"] }, () => {
  test("shows a lead icon, the words, a trailing icon and its kind", async () => {
    const a = (await mountSample("Btn.astro")).querySelector("a") as HTMLElement;
    expect(a.className).toBe("btn btn--primary");
    expect(a.getAttribute("href")).toBe("about/");
    expect(a.querySelectorAll("svg")).toHaveLength(2);
    expect(a.textContent?.trim()).toBe("About");
  });

  test("a plain button has no icons, and its held marks show", async () => {
    const a = (
      await mountSample("Btn.astro", {
        kind: undefined,
        lead: undefined,
        icon: undefined,
        label: "Go ⟦now⟧",
      })
    ).querySelector("a") as HTMLElement;
    expect(a.className).toBe("btn");
    expect(a.querySelector("svg")).toBeNull();
    expect(a.querySelector(".tbd")?.textContent).toBe("now");
  });
});
