// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The page header (components map row 9): its art for the page, set up once and hidden from screen
// readers, the one-part line as plain text, the parent as a link before the title, and the lede,
// meta and actions it has.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { heroArt } from "../../../src/lib/art";

describe("PageHeader", { tags: ["sanity"] }, () => {
  test("links its parent before the title, and draws the page's art", async () => {
    const h = (await mountSample("PageHeader.astro")).querySelector("header.ph") as HTMLElement;
    expect(h.querySelector(".ph-up")?.getAttribute("href")).toBe("../../professional/");
    expect(h.querySelector(".ph-here")?.textContent?.trim()).toBe("Software");
    expect(h.querySelector(".ph-trail")?.textContent?.trim()).toBe("Kick");
    expect(h.querySelector("nav")).toBeNull();
    expect(h.querySelector(".ph-lede")?.textContent?.trim()).toBe("Lede");
    const art = h.querySelector(".ph-art") as HTMLElement;
    expect(art.dataset["pageArt"]).toBe(heroArt("professional/software/"));
    expect(art.hasAttribute("data-page-art-label")).toBe(false);
    expect(h.querySelectorAll("[data-page-art]")).toHaveLength(1);
    expect(art.querySelector("img")?.getAttribute("alt")).toBe("");
    expect(h.querySelector(".ph-meta")).toBeNull();
    expect(h.querySelector(".actions")).toBeNull();
  });

  test("a top page has a plain title, its own art and name, and meta from a prop", async () => {
    const h = (
      await mountSample(
        "PageHeader.astro",
        {
          trail: undefined,
          kicker: undefined,
          lede: undefined,
          meta: "Meta",
          art: "studio",
          cls: "x",
        },
        "",
      )
    ).querySelector("header") as HTMLElement;
    expect(h.className).toBe("ph x");
    expect(h.querySelector(".ph-up")).toBeNull();
    expect(h.querySelector(".ph-trail")).toBeNull();
    expect(h.querySelector("h1")?.textContent?.trim()).toBe("Software");
    expect(h.querySelector(".ph-meta")?.textContent?.trim()).toBe("Meta");
    expect((h.querySelector(".ph-art") as HTMLElement).dataset["pageArt"]).toBe("studio");
  });

  test("a trail with no link above shows a plain title; slots fill meta and actions", async () => {
    const h = (
      await mountSample("PageHeader.astro", { trail: [["Here", ""]] }, undefined, {
        meta: "<b>M</b>",
        actions: "<a>A</a>",
      })
    ).querySelector("header") as HTMLElement;
    expect(h.querySelector(".ph-up")).toBeNull();
    expect(h.querySelector(".ph-meta b")?.textContent).toBe("M");
    expect(h.querySelector(".actions a")?.textContent).toBe("A");
  });

  test("empty slots show nothing", async () => {
    const h = (
      await mountSample("PageHeader.astro", {}, undefined, { meta: " ", actions: " " })
    ).querySelector("header") as HTMLElement;
    expect(h.querySelector(".ph-meta")).toBeNull();
    expect(h.querySelector(".actions")).toBeNull();
  });
});
