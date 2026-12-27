// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The home page's card: a photo or a cover, a play mark for films, a type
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
    [{ img: "studio/albums/antarctica/01" }, "img", false],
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
    // A link elsewhere says so to a screen reader, in the link's own name.
    expect(card.querySelector("a .vh")?.textContent ?? null).toBe(
      external ? " (goes to another site)" : null,
    );
  });

  test.each([
    [{ text: "Talk", lead: "mic" }, 1],
    [{ text: "Talk", trail: "arrow-right" }, 1],
    [{ text: "Talk" }, 0],
  ])("the pill %o has %i icon", async (tag, icons) => {
    const card = { href: "x/", media: { cover: "speaking" }, eye: "E", title: "T", tag };
    const pill = (await mountSample("HomeCard.astro", { card })).querySelector(".hm-tag");
    expect(pill?.querySelectorAll("svg")).toHaveLength(icons);
    expect(pill?.textContent?.trim()).toBe("Talk");
  });

  test("a logo with colors brings them for hover", async () => {
    const field = (
      await mountSample("HomeCard.astro", {
        card: {
          href: "x/",
          media: { logo: "speculators" },
          eye: "E",
          title: "T",
        },
      })
    ).querySelector(".hm-field") as HTMLElement;
    expect(field.querySelector("svg.hm-logo.hm-logo-col image")?.getAttribute("href")).toMatch(
      /speculators-color/,
    );
  });

  test("a project with a logo draws it as the subject of the software field, in the art's ink", async () => {
    const card = (
      await mountSample("HomeCard.astro", {
        card: {
          href: "x/",
          media: { logo: "sparseml" },
          eye: "E",
          title: "T",
        },
      })
    ).querySelector(".hm-c") as HTMLElement;
    const field = card.querySelector(".hm-field") as HTMLElement;
    // A still, not a picture the art runtime redraws: the logo takes the subject's place.
    expect(field.hasAttribute("data-page-art")).toBe(false);
    expect([...field.querySelectorAll("img")].map((i) => i.className)).toEqual(["hm-fl", "hm-fd"]);
    expect(field.querySelector(".hm-fl")?.getAttribute("src")).toContain("software-field-light");
    expect(field.querySelector("svg.hm-logo rect")?.getAttribute("fill")).toBe("currentColor");
    // SparseML has one color, so it turns teal on hover and has no color logo.
    expect(field.querySelector(".hm-logo-col")).toBeNull();
    expect(card.querySelectorAll(".page-art[data-page-art]")).toHaveLength(0);
  });

  test("an accent logo lays its colored parts over its ink", async () => {
    const card = (
      await mountSample("HomeCard.astro", {
        card: {
          href: "x/",
          media: { logo: "guidellm" },
          eye: "E",
          title: "T",
        },
      })
    ).querySelector(".hm-c") as HTMLElement;
    const col = card.querySelector(".hm-logo-col");
    expect(col?.classList.contains("logo--accent")).toBe(true);
    expect(col?.querySelector("image")?.getAttribute("href")).toMatch(/guidellm-accent/);
  });
});
