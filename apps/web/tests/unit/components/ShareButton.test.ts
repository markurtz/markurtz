// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Share button and its menu: hidden until the script runs, a menu of copies with what each
// says once done, the embed only where there is one, and an id of its own for each menu.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("ShareButton", { tags: ["sanity"] }, () => {
  test("a closed menu of link, embed and credit, each saying what it copied", async () => {
    const share = (await mountSample("ShareButton.astro")).querySelector(
      "[data-share]",
    ) as HTMLElement;
    expect(share.hidden).toBe(true);
    const button = share.querySelector("button") as HTMLElement;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-label")).toBe("Share Photo 1");
    expect(button.textContent?.trim()).toBe("Share");
    const menu = share.querySelector("[role=menu]") as HTMLElement;
    expect(menu.hidden).toBe(true);
    expect(button.getAttribute("aria-controls")).toBe(menu.id);
    const picks = [...menu.querySelectorAll<HTMLElement>("[role=menuitem]")];
    expect(picks.map((p) => p.textContent?.trim())).toEqual([
      "Copy link",
      "Copy embed code",
      "Copy credit line",
    ]);
    expect(picks.map((p) => p.dataset["done"])).toEqual([
      "Link copied",
      "Embed code copied",
      "Credit line copied",
    ]);
    expect(picks[0]?.dataset["shareCopy"]).toBe("https://markurtz.com/x/");
  });

  test("a page with no embed offers only its link and credit line", async () => {
    const body = await mountSample("ShareButton.astro", {
      share: { page: "https://markurtz.com/y/", credit: "Credit", label: "Y" },
    });
    expect([...body.querySelectorAll("[role=menuitem]")].map((p) => p.textContent?.trim())).toEqual(
      ["Copy link", "Copy credit line"],
    );
  });
});
