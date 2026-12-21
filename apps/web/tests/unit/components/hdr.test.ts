// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// HDR photos: the large views offer an HDR photo's HDR copies to HDR screens only, in a picture
// whose first source asks for a high dynamic range; cards, grids and SDR photos stay as they were.
import { describe, expect, test } from "vitest";
import { HDR_KEY, SDR_KEY, withHdrPhoto } from "../../helpers/hdr";

const PAGE = "studio/albums/[slug]/[which].astro";

describe("HDR photos", { tags: ["sanity"] }, () => {
  test("a large view offers HDR screens the HDR copies, with the WebP for every other", async () => {
    const { mountSample } = await withHdrPhoto(() => import("../../helpers/components"));
    const body = await mountSample("Img.astro", { key: HDR_KEY, hdr: "full" });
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
    const { mountSample } = await withHdrPhoto(() => import("../../helpers/components"));
    for (const props of [{ key: HDR_KEY }, { key: SDR_KEY, hdr: "full" }]) {
      // oxlint-disable-next-line no-await-in-loop -- two mounts, in turn
      const body = await mountSample("Img.astro", props);
      expect(body.querySelector("picture, source")).toBeNull();
      expect(body.querySelector("img:not(.pic-blur)")?.className).toBe("");
    }
  });

  test("an HDR photo's page shows it in HDR, opens the viewer in HDR and says it is HDR", async () => {
    const { renderRoute } = await withHdrPhoto(() => import("../../helpers/pages"));
    const { doc } = await renderRoute(PAGE, { slug: "hdr-album", which: "01" });
    expect(doc.querySelector(".item-media source")?.getAttribute("media")).toBe(
      "(dynamic-range: high)",
    );
    expect(doc.querySelector(".item-media img.hdr-full")).not.toBeNull();
    expect(doc.querySelector("[data-full-hdr]")?.getAttribute("data-full-hdr")).toMatch(
      /hdr-album\/01\/2400-0123abcd-hdr\.jpg$/,
    );
    const chip = [...doc.querySelectorAll(".dv-chips a.chip")].find(
      (a) => a.textContent?.trim() === "HDR",
    );
    expect(chip?.getAttribute("href")).toBe("../../../../colophon/#hdr-photos");
  });

  test("an SDR photo's page is as it was: no HDR source, copy or chip", async () => {
    const { renderRoute } = await withHdrPhoto(() => import("../../helpers/pages"));
    const { doc } = await renderRoute(PAGE, { slug: "hdr-album", which: "02" });
    expect(doc.querySelector("picture, source, [data-full-hdr]")).toBeNull();
    const chips = [...doc.querySelectorAll(".dv-chips .chip")].map((c) => c.textContent?.trim());
    expect(chips).not.toContain("HDR");
  });

  test("an album's grid stays SDR; its HDR photo opens the viewer in HDR", async () => {
    const { renderRoute } = await withHdrPhoto(() => import("../../helpers/pages"));
    const { doc } = await renderRoute("studio/albums/[slug]/index.astro", { slug: "hdr-album" });
    expect(doc.querySelector(".gallery picture, .gallery source")).toBeNull();
    const links = [...doc.querySelectorAll(".gallery [data-lightbox]")].map((a) =>
      a.hasAttribute("data-full-hdr"),
    );
    expect(links).toEqual([true, false]);
  });

  test("a YouTube picture has no HDR copy", async () => {
    const { hdrSrc } = await import("../../../src/lib/html");
    expect(hdrSrc("yt-aaaaaaaaaaa")).toBeUndefined();
  });
});
