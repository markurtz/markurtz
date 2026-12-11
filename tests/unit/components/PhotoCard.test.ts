// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A photo card (components map row 1): framed or with its title over the photo; one photo, a mosaic
// with a +n, a film leading it (playing on hover only once uploaded), or the grid art.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { buildFilm, withMedia } from "../../helpers/builders";

const P = [
  "studio/antarctica/01",
  "workshop/coffee-table/01",
  "workshop/pet-shelf/01",
  "workshop/kitchen-table/01",
  "workshop/queen-bed/01",
];
const card = async (props: Record<string, unknown>): Promise<HTMLElement> =>
  (await mountSample("PhotoCard.astro", props)).querySelector("article") as HTMLElement;

describe("PhotoCard", { tags: ["sanity"] }, () => {
  test("one photo, framed, with its count and its line", async () => {
    const c = await card({ id: "a" });
    expect(c.className).toBe("card gc");
    expect(c.id).toBe("a");
    expect(c.querySelectorAll(".gc-main img:not(.pic-blur)")).toHaveLength(1);
    expect(c.querySelector(".gc-mos")).toBeNull();
    expect(c.querySelector(".shot-count")?.textContent).toBe("3 photos");
    expect(c.querySelector(".tile-desc")?.textContent?.trim()).toBe("Desc");
    expect((c.querySelector(".gc-body") as HTMLElement).hidden).toBe(false);
  });

  test("three or more photos make a mosaic with a +n, and drop the count", async () => {
    const c = await card({ photos: P, priority: true });
    expect(c.querySelector(".gc-mos")).not.toBeNull();
    expect(c.querySelectorAll(".gc-main img:not(.pic-blur)")).toHaveLength(3);
    expect(c.querySelector(".gc-last b")?.textContent).toBe("+2");
    expect(c.querySelector(".shot-count")).toBeNull();
  });

  test("exactly three photos fill the mosaic with no +n", async () => {
    expect((await card({ photos: P.slice(0, 3) })).querySelector(".gc-last b")).toBeNull();
  });

  test("a film still to come leads with its poster and no preview", async () => {
    const c = await card({
      photos: P.slice(0, 2),
      film: { key: "studio/antarctica/film", dur: "1:00" },
    });
    expect(c.className).toBe("card gc gc--video");
    expect(c.querySelector(".vlead")?.hasAttribute("data-hoverplay")).toBe(false);
    expect(c.querySelector("video")).toBeNull();
    expect(c.querySelector(".vm-hover")?.textContent).not.toContain("1:00");
    expect(c.querySelector(".gc-last b")).toBeNull();
  });

  test("an uploaded film previews on hover, unless the card asks it not to", async () => {
    withMedia({ films: [buildFilm()] });
    const film = { key: "studio/an-album/film", dur: "2:30" };
    const c = await card({ photos: P, film });
    expect(c.querySelector(".vlead")?.hasAttribute("data-hoverplay")).toBe(true);
    expect(c.querySelector("video.vm-clip")?.getAttribute("aria-hidden")).toBe("true");
    expect(c.querySelector(".vm-hover")?.textContent).toContain(t("film.hover").trim());
    expect(c.querySelector(".vm-hover")?.textContent).toContain("2:30");
    expect(c.querySelector(".gc-last b")?.textContent).toBe("+3");
    expect((await card({ film, hover: false })).querySelector("video")).toBeNull();
  });

  test("with its title over the photo, a badge, and no description", async () => {
    const c = await card({ over: true, badge: "New", desc: "" });
    expect(c.className).toBe("card gc gc--over");
    expect(c.querySelector(".gc-over a")?.getAttribute("href")).toBe("x/");
    expect((c.querySelector(".gc-body") as HTMLElement).hidden).toBe(true);
    expect(c.querySelector(".tile-badge")?.textContent).toBe("New");
    expect(c.querySelector(".tile-desc")).toBeNull();
  });

  test("grid art stands in for a photo; no photos and no count shows nothing", async () => {
    expect(
      (await card({ gridArt: "Grid" })).querySelector(".grid-art")?.getAttribute("aria-label"),
    ).toBe("Grid");
    const bare = await card({ photos: [], count: "" });
    expect(bare.querySelector(".gc-main")?.children).toHaveLength(0);
    expect(bare.querySelector(".shot-count")).toBeNull();
    expect(bare.hasAttribute("id")).toBe(false);
  });
});
