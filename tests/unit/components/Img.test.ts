// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A photo by key (components map rows 1 and 2): a local photo through astro:assets, a placeholder,
// YouTube's thumbnail, or the media host; its alt from the page or else media.yaml. A photo with a
// blurred preview sits over it in a .pic wrapper (media N-035, media N-101).
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { imageByKey } from "../../../src/lib/content";

/** The photo itself, not its preview. */
const PHOTO = "img:not(.pic-blur)";

describe("Img", { tags: ["sanity"] }, () => {
  test("a photo on the media host takes media.yaml's alt and loads lazily", async () => {
    const img = (await mountSample("Img.astro", { alt: undefined })).querySelector(
      PHOTO,
    ) as HTMLElement;
    expect(img.getAttribute("alt")).toBe(imageByKey("studio/antarctica/01").alt);
    expect(img.getAttribute("srcset")).toBeTruthy();
    expect(img.getAttribute("sizes")).toBe("100vw");
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  test("the page's main photo loads first; a class carries over", async () => {
    const img = (await mountSample("Img.astro", { priority: true, cls: "hero" })).querySelector(
      PHOTO,
    ) as HTMLElement;
    expect(img.getAttribute("fetchpriority")).toBe("high");
    expect(img.hasAttribute("loading")).toBe(false);
    expect((img.parentElement as HTMLElement).className).toBe("pic hero");
  });

  test("a placeholder has no srcset, and its alt is the page's", async () => {
    const img = (
      await mountSample("Img.astro", { key: "studio/antarctica/02", alt: "Soon" })
    ).querySelector("img") as HTMLElement;
    expect(img.hasAttribute("srcset")).toBe(false);
    expect(img.hasAttribute("sizes")).toBe(false);
    expect(img.getAttribute("alt")).toBe("Soon");
    expect(img.className).toBe("");
    expect(img.closest(".pic")).toBeNull();
  });

  test("a YouTube thumbnail is decorative unless the page names it", async () => {
    const img = (
      await mountSample("Img.astro", { key: "yt-aaaaaaaaaaa", alt: undefined })
    ).querySelector("img") as HTMLElement;
    expect(img.getAttribute("src")).toContain("aaaaaaaaaaa");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.closest(".pic")).toBeNull();
  });

  test.each(["studio/antarctica/01", "site/avatar"])(
    "media N-101: %s sits over its blurred preview, hidden from assistive tech",
    async (key) => {
      const body = await mountSample("Img.astro", { key, alt: "A photo", cls: "" });
      const pic = body.querySelector(".pic") as HTMLElement;
      expect(pic.className).toBe("pic");
      const [blur, photo] = [...pic.children] as HTMLElement[];
      expect(blur?.className).toBe("pic-blur");
      expect(blur?.getAttribute("src")).toBe(imageByKey(key).preview);
      expect(blur?.getAttribute("alt")).toBe("");
      expect(blur?.getAttribute("aria-hidden")).toBe("true");
      expect([blur?.getAttribute("width"), blur?.getAttribute("height")]).toEqual([
        photo?.getAttribute("width"),
        photo?.getAttribute("height"),
      ]);
      expect(photo?.getAttribute("alt")).toBe("A photo");
    },
  );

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
      ).querySelector(PHOTO) as HTMLElement;
      expect(img.getAttribute("loading")).toBe(loading);
      expect(img.getAttribute("srcset")).toBeTruthy();
      expect(img.getAttribute("alt")).toBe("Me");
    },
  );
});
