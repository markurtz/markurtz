// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo by key: a placeholder, YouTube's thumbnail, or the media host (the site's own photos are
// Home's files there); its alt from the page or else its record. A photo with a
// blurred preview sits over it in a .pic wrapper.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { imageByKey } from "../../../src/lib/content";

/** The photo itself, not its preview. */
const PHOTO = "img:not(.pic-blur)";

describe("Img", { tags: ["sanity"] }, () => {
  test("a photo on the media host takes its record's alt and loads lazily", async () => {
    const img = (await mountSample("Img.astro", { alt: undefined })).querySelector(
      PHOTO,
    ) as HTMLElement;
    expect(img.getAttribute("alt")).toBe(imageByKey("studio/albums/antarctica/01").alt);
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
      await mountSample("Img.astro", { key: "site/coming-soon", alt: "Soon" })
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

  test("a photo sits over its blurred preview, hidden from assistive tech", async () => {
    const key = "studio/albums/antarctica/01";
    const body = await mountSample("Img.astro", { key, alt: "A photo", cls: "" });
    const pic = body.querySelector(".pic") as HTMLElement;
    expect(pic.className).toBe("pic");
    const [blur, photo] = [...pic.children] as HTMLElement[];
    expect(blur?.className).toBe("pic-blur");
    expect(blur?.getAttribute("src")).toBe(imageByKey(key).preview);
    // The empty alt already hides it; aria-hidden on top isn't allowed on an image with no role.
    expect(blur?.getAttribute("alt")).toBe("");
    expect(blur?.hasAttribute("aria-hidden")).toBe(false);
    expect([blur?.getAttribute("width"), blur?.getAttribute("height")]).toEqual([
      photo?.getAttribute("width"),
      photo?.getAttribute("height"),
    ]);
    expect(photo?.getAttribute("alt")).toBe("A photo");
  });
});
