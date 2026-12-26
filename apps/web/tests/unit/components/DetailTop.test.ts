// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The details view: the same order in all three ways it opens (up link and title, one line, chips,
// then buttons and Share), with the cover behind the title, beside it, or none.
import { describe, expect, test } from "vitest";
import { PHOTO, YT, mountSample } from "../../helpers/components";
import { HDR_KEY, withHdrPhoto } from "../../helpers/hdr";

describe("DetailTop", { tags: ["sanity"] }, () => {
  test("a cover behind the title, then the chips and Share under it", async () => {
    const body = await mountSample("DetailTop.astro", { line: "One line" });
    const head = body.querySelector("header.dv--behind") as HTMLElement;
    expect(head.classList.contains("dv--art")).toBe(false);
    expect(head.querySelector("img")).not.toBeNull();
    expect(head.querySelector("h1 .ph-up")?.getAttribute("href")).toBe("../../../studio/");
    expect(head.querySelector("h1 .ph-here")?.textContent).toBe("Antarctica");
    expect(head.querySelector(".dv-line")?.textContent).toBe("One line");
    const after = body.querySelector(".dv-body") as HTMLElement;
    expect(after.querySelector(".dv-chips")).not.toBeNull();
    expect(after.querySelector("[data-share]")).not.toBeNull();
  });

  test("with no photo it shows its page drawing, and the line slot takes markup", async () => {
    const body = await mountSample(
      "DetailTop.astro",
      { cover: { art: "blog" }, chips: [], share: undefined },
      undefined,
      { line: '<a href="https://example.com/">First ran</a>' },
    );
    const head = body.querySelector("header") as HTMLElement;
    expect(head.classList.contains("dv--art")).toBe(true);
    expect(head.querySelector("[data-page-art]")?.getAttribute("data-page-art")).toBe("blog");
    expect(head.querySelector(".dv-line a")?.textContent).toBe("First ran");
    expect(body.querySelector(".dv-body")).toBeNull();
  });

  test("beside the title: text, line, chips and buttons on the left, the cover on the right", async () => {
    const body = await mountSample(
      "DetailTop.astro",
      { mode: "side", line: "A table", cover: { img: PHOTO } },
      undefined,
      { actions: '<button class="btn" type="button">Cook</button>' },
    );
    const text = body.querySelector(".dv-text") as HTMLElement;
    expect([...text.children].map((c) => c.className.split(" ")[0])).toEqual([
      "ph-title",
      "ph-lede",
      "dv-chips",
      "dv-acts",
    ]);
    expect(text.querySelector(".dv-acts")?.textContent).toContain("Cook");
    expect(body.querySelector(".dv-side img")).not.toBeNull();
  });

  test("beside the title, a video plays in place and a thing with no picture shows none", async () => {
    const video = await mountSample("DetailTop.astro", { mode: "side", cover: { yt: YT } });
    expect(video.querySelector(".dv-side [data-yt]")).not.toBeNull();
    const none = await mountSample("DetailTop.astro", {
      mode: "side",
      cover: {},
      chips: [],
      share: undefined,
    });
    expect(none.querySelector(".dv-side")?.children).toHaveLength(0);
    expect(none.querySelector(".dv-acts")).toBeNull();
  });

  test("a plain one has no cover at all", async () => {
    const body = await mountSample("DetailTop.astro", { mode: "plain", cover: undefined });
    expect(body.querySelector("header.dv--plain")).not.toBeNull();
    expect(body.querySelector(".dv-side")).toBeNull();
    expect(body.querySelector("img")).toBeNull();
  });

  test("more covers cross-fade over the first, behind the title or beside it", async () => {
    const slides = ["lab/projects/coffee-table/01"];
    const behind = (await mountSample("DetailTop.astro", { slides })).querySelector(
      "header",
    ) as HTMLElement;
    expect(behind.hasAttribute("data-slides")).toBe(true);
    expect(behind.querySelectorAll(".dv-slide")).toHaveLength(1);
    const side = await mountSample("DetailTop.astro", { slides, mode: "side" });
    expect(side.querySelector(".dv-side-open[data-slides] .dv-slide")).not.toBeNull();
    const one = (await mountSample("DetailTop.astro")).querySelector("header") as HTMLElement;
    expect(one.hasAttribute("data-slides")).toBe(false);
  });
});

describe("HDR photos", { tags: ["sanity"] }, () => {
  test("a page top's further covers are offered in HDR like its first", async () => {
    const { mountSample: mountHdr } = await withHdrPhoto(() => import("../../helpers/components"));
    for (const mode of ["behind", "side"]) {
      // oxlint-disable-next-line no-await-in-loop -- two mounts, in turn
      const body = await mountHdr("DetailTop.astro", { slides: [HDR_KEY], hdr: true, mode });
      const slide = body.querySelector(".dv-slide") as HTMLElement;
      const source = (slide.closest("picture") ?? slide).querySelector("source");
      expect(source?.getAttribute("media")).toBe("(dynamic-range: high)");
    }
    const plain = await mountHdr("DetailTop.astro", { slides: [HDR_KEY] });
    expect(plain.querySelector(".dv-slide source, picture .dv-slide")).toBeNull();
  });
});
