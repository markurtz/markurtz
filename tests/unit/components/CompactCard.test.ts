// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A compact highlight card (components map row 7): a thumbnail or an icon tile, and an external
// mark only for links elsewhere.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";

describe("CompactCard", { tags: ["sanity"] }, () => {
  test("shows its thumbnail, eyebrow and title", async () => {
    const card = (await mountSample("CompactCard.astro")).querySelector(".cp") as HTMLElement;
    expect(card.querySelector(".cp-media")?.className).toBe("cp-media");
    expect(card.querySelector("img")).not.toBeNull();
    expect(card.querySelector(".eyebrow")?.textContent?.trim()).toBe("Talk · 2024");
    expect(card.querySelector("a")?.hasAttribute("rel")).toBe(false);
    expect(card.querySelector(".ext")).toBeNull();
  });

  test("with no thumbnail shows an icon tile; an external link is marked", async () => {
    const card = (
      await mountSample("CompactCard.astro", {
        card: { href: "https://x.test/", eye: "E", title: "T", iconName: "book", external: true },
      })
    ).querySelector(".cp") as HTMLElement;
    expect(card.querySelector(".cp-media--icon svg")).not.toBeNull();
    expect(card.querySelector("a")?.getAttribute("rel")).toBe("noopener");
    expect(card.querySelector(".ext")).not.toBeNull();
  });
});
