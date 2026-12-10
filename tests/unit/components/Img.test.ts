// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A photo by key (components map rows 1 and 2): a local photo through astro:assets, a placeholder,
// YouTube's thumbnail, or the media host; its alt from the page or else media.yaml.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { imageByKey } from "../../../src/lib/content";

describe("Img", { tags: ["sanity"] }, () => {
  test("a photo on the media host takes media.yaml's alt and loads lazily", async () => {
    const img = (await mountSample("Img.astro", { alt: undefined })).querySelector(
      "img",
    ) as HTMLElement;
    expect(img.getAttribute("alt")).toBe(imageByKey("studio/antarctica/01").alt);
    expect(img.getAttribute("srcset")).toBeTruthy();
    expect(img.getAttribute("sizes")).toBe("100vw");
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  test("the page's main photo loads first; a class carries over", async () => {
    const img = (await mountSample("Img.astro", { priority: true, cls: "hero" })).querySelector(
      "img",
    ) as HTMLElement;
    expect(img.getAttribute("fetchpriority")).toBe("high");
    expect(img.hasAttribute("loading")).toBe(false);
    expect(img.className).toBe("hero");
  });

  test("a placeholder has no srcset, and its alt is the page's", async () => {
    const img = (
      await mountSample("Img.astro", { key: "studio/antarctica/02", alt: "Soon" })
    ).querySelector("img") as HTMLElement;
    expect(img.hasAttribute("srcset")).toBe(false);
    expect(img.hasAttribute("sizes")).toBe(false);
    expect(img.getAttribute("alt")).toBe("Soon");
  });

  test("a YouTube thumbnail is decorative unless the page names it", async () => {
    const img = (
      await mountSample("Img.astro", { key: "yt-aaaaaaaaaaa", alt: undefined })
    ).querySelector("img") as HTMLElement;
    expect(img.getAttribute("src")).toContain("aaaaaaaaaaa");
    expect(img.getAttribute("alt")).toBe("");
  });

  test.each([
    [false, "lazy"],
    [true, "eager"],
  ])(
    "a local photo goes through astro:assets (priority %s loads %s)",
    async (priority, loading) => {
      const img = (
        await mountSample("Img.astro", {
          key: "site/avatar",
          alt: "Me",
          priority,
          cls: priority ? "x" : "",
        })
      ).querySelector("img") as HTMLElement;
      expect(img.getAttribute("loading")).toBe(loading);
      expect(img.getAttribute("srcset")).toBeTruthy();
      expect(img.getAttribute("alt")).toBe("Me");
    },
  );
});
