// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A compact highlight card: a thumbnail or an icon tile, and an external
// mark only for links elsewhere.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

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
    // The mark is in the link, so its words are part of the link's name.
    expect(card.querySelector("a .ext")).not.toBeNull();
    expect(card.querySelector("a .vh")).not.toBeNull();
  });

  test("a project's logo sits in the large logo tile in place of the media", async () => {
    const card = (
      await mountSample("CompactCard.astro", {
        card: { href: "x/", eye: "E", title: "T", logo: "guidellm" },
      })
    ).querySelector(".cp") as HTMLElement;
    expect(card.querySelector(".cp-media")).toBeNull();
    expect(card.querySelector(".ltile")?.className).toBe("ltile ltile--lg ltile--accent cp-tile");
  });
});
