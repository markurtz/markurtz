// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Page art (components map, page frame): a card's art follows the pointer, an edge picture loops
// once; a numbered variant shows its subject's still. The art is decoration: no label.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("ArtPic", { tags: ["sanity"] }, () => {
  test("a card's picture follows the pointer and names its subject", async () => {
    const art = (await mountSample("ArtPic.astro")).querySelector(".page-art") as HTMLElement;
    expect(art.dataset["pageArt"]).toBe("speaking");
    expect(art.dataset["pageArtMode"]).toBe("hover");
    expect(art.querySelector("img")?.getAttribute("loading")).toBe("lazy");
    expect(art.querySelector("img")?.getAttribute("alt")).toBe("");
  });

  test("an edge picture loops once and keeps its class; a numbered variant uses its subject", async () => {
    const art = (
      await mountSample("ArtPic.astro", {
        kind: "covers",
        name: "speaking-2",
        cls: "edge-art",
        lazy: false,
      })
    ).querySelector(".page-art") as HTMLElement;
    expect(art.className).toBe("edge-art art page-art");
    expect(art.dataset["pageArt"]).toBe("speaking");
    expect(art.hasAttribute("data-page-art-once")).toBe(true);
    expect(art.hasAttribute("data-page-art-label")).toBe(false);
    expect(art.querySelector("img")?.hasAttribute("loading")).toBe(false);
  });

  test("a card picture with a class keeps it", async () => {
    const art = (await mountSample("ArtPic.astro", { cls: "x" })).querySelector(".page-art");
    expect(art?.className).toBe("x art page-art");
  });
});
