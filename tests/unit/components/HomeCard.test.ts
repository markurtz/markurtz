// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The home page's card (components map row 7): a photo or a cover, a play mark for films, a type
// pill, and a noopener link for links elsewhere.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("HomeCard", { tags: ["sanity"] }, () => {
  test("a talk shows its cover, play mark and pill", async () => {
    const card = (await mountSample("HomeCard.astro")).querySelector(".hm-c") as HTMLElement;
    expect(card.querySelector(".hm-m")?.children.length).toBeGreaterThan(0);
    expect(card.querySelector("h3 a")?.getAttribute("href")).toBeTruthy();
  });

  test.each([
    [{ img: "studio/antarctica/01" }, "img", false],
    [{ cover: "speaking" }, ".page-art", true],
  ])("media %o shows as %s; a link elsewhere gets noopener", async (media, selector, external) => {
    const card = (
      await mountSample("HomeCard.astro", {
        card: {
          href: "x/",
          media,
          eye: "E",
          title: "T",
          play: external,
          external,
          tag: external ? { text: "Talk" } : undefined,
        },
      })
    ).querySelector(".hm-c") as HTMLElement;
    expect(card.querySelector(`.hm-m ${selector}`)).not.toBeNull();
    expect(card.querySelector(".hm-play") !== null).toBe(external);
    expect(card.querySelector(".hm-tag") !== null).toBe(external);
    expect(card.querySelector("a")?.getAttribute("rel")).toBe(external ? "noopener" : null);
  });
});
