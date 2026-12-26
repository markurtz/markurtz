// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo card: framed or with its title over the photo; one photo, a mosaic
// with a +n, a film leading it (playing on hover only once uploaded), or the grid art.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { addPlannedFilm, buildFilm, withMedia } from "../../helpers/builders";

const P = [
  "studio/albums/antarctica/01",
  "lab/projects/coffee-table/01",
  "lab/projects/pet-shelf/01",
  "lab/projects/kitchen-table/01",
  "lab/projects/queen-bed/01",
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
    expect(c.querySelector(".gc-body")).not.toBeNull();
    expect(c.querySelector(".gc-over")).toBeNull();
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
      film: { key: addPlannedFilm(), dur: "1:00" },
    });
    expect(c.className).toBe("card gc gc--video");
    expect(c.querySelector(".vlead")?.hasAttribute("data-hoverplay")).toBe(false);
    expect(c.querySelector("video")).toBeNull();
    expect(c.querySelector(".vm-hover")?.textContent).not.toContain("1:00");
    // No length follows, so the hidden word is "Film" alone, with no comma left hanging.
    expect(c.querySelector(".vm-hover .vh")?.textContent?.trim()).toBe("Film");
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
    expect(c.querySelector(".vm-hover .vh")?.textContent?.trim()).toBe("Film,");
    expect(c.querySelector(".gc-last b")?.textContent).toBe("+3");
    expect((await card({ film, hover: false })).querySelector("video")).toBeNull();
  });

  test("with its title over the photo, a badge, and no description", async () => {
    const c = await card({ over: true, badge: "New", desc: "" });
    expect(c.className).toBe("card gc gc--over");
    expect(c.querySelector(".gc-over a")?.getAttribute("href")).toBe("x/");
    // The words are on the photo alone: one title, one link.
    expect(c.querySelector(".gc-body")).toBeNull();
    expect(c.querySelectorAll("h3")).toHaveLength(1);
    expect(c.querySelectorAll("a.stretch")).toHaveLength(1);
    expect(c.querySelector(".tile-badge")?.textContent).toBe("New");
    expect(c.querySelector(".tile-desc")).toBeNull();
  });

  test("the link on the photo keeps what the framed one has: leaving the site, playing in place", async () => {
    const out = await card({ over: true, external: true, plays: true });
    const a = out.querySelector(".gc-over a") as HTMLAnchorElement;
    expect(a.getAttribute("rel")).toBe("noopener");
    expect(a.hasAttribute("data-plays")).toBe(true);
    const framed = (await card({ external: true, plays: true })).querySelector(
      ".gc-body a",
    ) as HTMLAnchorElement;
    expect(framed.getAttribute("rel")).toBe("noopener");
    expect(framed.hasAttribute("data-plays")).toBe(true);
    // With nowhere to go, the title on the photo is plain words.
    const still = await card({ over: true, href: "" });
    expect(still.querySelector(".gc-over a")).toBeNull();
    expect(still.querySelector(".gc-over h3")?.textContent?.trim()).not.toBe("");
  });

  test("a drawing stands in for a photo; no photos and no count shows nothing", async () => {
    expect(
      (await card({ art: "talk-mic" }))
        .querySelector("[data-page-art]")
        ?.getAttribute("data-page-art"),
    ).toBe("talk-mic");
    const bare = await card({ photos: [], count: "" });
    expect(bare.querySelector(".gc-main")?.children).toHaveLength(0);
    expect(bare.querySelector(".shot-count")).toBeNull();
    expect(bare.hasAttribute("id")).toBe(false);
  });
});
