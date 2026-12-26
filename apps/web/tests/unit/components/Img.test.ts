// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo by key: a placeholder, YouTube's thumbnail, or the media host (the site's own photos are
// Home's files there); its alt from the page or else its record. A photo with a
// blurred preview sits over it in a .pic wrapper.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { imageByKey } from "../../../src/lib/content";
import { HDR_KEY, SDR_KEY, withHdrPhoto } from "../../helpers/hdr";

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

// HDR photos: the large views offer an HDR photo's HDR copies to HDR screens only, in a picture
// whose first source asks for a high dynamic range; cards and SDR photos stay as they were.
describe("HDR photos", { tags: ["sanity"] }, () => {
  test("a large view offers HDR screens the HDR copies, with the WebP for every other", async () => {
    const { mountSample: mountHdr } = await withHdrPhoto(() => import("../../helpers/components"));
    const body = await mountHdr("Img.astro", { key: HDR_KEY, hdr: "full" });
    const source = body.querySelector("picture > source") as HTMLSourceElement;
    expect(source.getAttribute("media")).toBe("(dynamic-range: high)");
    expect(source.getAttribute("type")).toBe("image/jpeg");
    expect(source.getAttribute("srcset")).toMatch(
      /hdr-album\/01\/480-0123abcd-hdr\.jpg 480w, .*\/2400-0123abcd-hdr\.jpg 2400w$/,
    );
    expect(source.getAttribute("sizes")).toBe("100vw");
    const img = body.querySelector("picture > img") as HTMLImageElement;
    expect(img.getAttribute("srcset")).toMatch(/480-0123abcd\.webp 480w/);
    expect(img.className).toBe("hdr-full");
    // The picture sits in the preview's wrapper, as the photo would on its own.
    expect(body.querySelector(".pic > picture")).not.toBeNull();
  });

  test("a card, or an SDR photo, gets the WebP alone", async () => {
    const { mountSample: mountHdr } = await withHdrPhoto(() => import("../../helpers/components"));
    for (const props of [{ key: HDR_KEY }, { key: SDR_KEY, hdr: "full" }]) {
      // oxlint-disable-next-line no-await-in-loop -- two mounts, in turn
      const body = await mountHdr("Img.astro", props);
      expect(body.querySelector("picture, source")).toBeNull();
      expect(body.querySelector("img:not(.pic-blur)")?.className).toBe("");
    }
  });
});
