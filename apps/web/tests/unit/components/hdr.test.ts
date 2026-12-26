// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// HDR photos: the large views offer an HDR photo's HDR copies to HDR screens only, in a picture
// whose first source asks for a high dynamic range, and so do album grids; cards and SDR photos
// stay as they were.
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

  test("a page top's further covers are offered in HDR like its first", async () => {
    const { mountSample } = await withHdrPhoto(() => import("../../helpers/components"));
    for (const mode of ["behind", "side"]) {
      // oxlint-disable-next-line no-await-in-loop -- two mounts, in turn
      const body = await mountSample("DetailTop.astro", { slides: [HDR_KEY], hdr: true, mode });
      const slide = body.querySelector(".dv-slide") as HTMLElement;
      const source = (slide.closest("picture") ?? slide).querySelector("source");
      expect(source?.getAttribute("media")).toBe("(dynamic-range: high)");
    }
    const plain = await mountSample("DetailTop.astro", { slides: [HDR_KEY] });
    expect(plain.querySelector(".dv-slide source, picture .dv-slide")).toBeNull();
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

  test("an album's grid offers HDR screens its HDR photo, kept near the white; SDR stay WebP", async () => {
    const { renderRoute } = await withHdrPhoto(() => import("../../helpers/pages"));
    const { doc } = await renderRoute("studio/albums/[slug]/index.astro", { slug: "hdr-album" });
    const sources = [...doc.querySelectorAll(".gallery picture > source")];
    expect(sources).toHaveLength(1);
    expect(sources[0]?.getAttribute("media")).toBe("(dynamic-range: high)");
    expect(sources[0]?.getAttribute("srcset")).toMatch(/hdr-album\/01\/480-0123abcd-hdr\.jpg 480w/);
    expect(doc.querySelector(".gallery picture > img")?.className).toBe("hdr-soft");
    expect(doc.querySelector(".gallery img.hdr-full")).toBeNull();
    const links = [...doc.querySelectorAll(".gallery [data-lightbox]")].map((a) =>
      a.hasAttribute("data-full-hdr"),
    );
    expect(links).toEqual([true, false]);
  });

  test("the viewer and a photo's own page use the whole headroom in both themes", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile(
      new URL("../../../src/styles/site/01-base.css", import.meta.url),
      "utf8",
    );
    const rules = [...css.matchAll(/([^{}]+)\{[^}]*dynamic-range-limit:\s*([\w-]+)/g)].map(
      ([, selector, limit]) => [(selector ?? "").trim().split("\n").at(-1), limit],
    );
    expect(rules).toEqual([
      ["img", "constrained"],
      [":is(.pv-frame img, img.hdr-full)", "no-limit"],
    ]);
  });

  test("a YouTube picture has no HDR copy", async () => {
    const { hdrSrc } = await import("../../../src/lib/html");
    expect(hdrSrc("yt-aaaaaaaaaaa")).toBeUndefined();
  });
});
