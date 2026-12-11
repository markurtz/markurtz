// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Photos in justified rows (components map row 5): each a ratio class, a viewer link and the three
// buttons; the film joins the viewer set once uploaded; nested galleries leave the set to the timeline.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { buildFilm, withMedia } from "../../helpers/builders";

/** An uploaded film (the real ones are all still to come). */
const FILM = { key: buildFilm().key };
import { filmed } from "../../helpers/components";
import { ratioClass } from "../../../src/lib/gallery";
import { dims } from "../../../src/lib/html";
import { fill } from "../../../src/lib/cards";

const list = async (props: Record<string, unknown> = {}): Promise<HTMLElement> =>
  (await mountSample("Gallery.astro", props)).querySelector("ul.gallery") as HTMLElement;

describe("Gallery", { tags: ["sanity"] }, () => {
  test("each photo has its ratio class, a viewer link and its buttons", async () => {
    const ul = await list();
    expect(ul.hasAttribute("data-gallery")).toBe(true);
    expect(ul.dataset["caption"]).toBe(filmed.title);
    expect(ul.hasAttribute("data-film")).toBe(false);
    const li = ul.querySelector("li") as HTMLElement;
    const [w, h] = dims("studio/antarctica/01");
    expect(li.className).toBe(ratioClass(w / h));
    expect(li.querySelector("a")?.hasAttribute("data-lightbox")).toBe(true);
    expect(li.querySelector("a")?.dataset["link"]).toBeTruthy();
    expect(li.querySelectorAll(".tile-acts button")).toHaveLength(3);
  });

  test("without JavaScript a photo links to its own page; the viewer reads the file from data-full", async () => {
    const a = (await list()).querySelector("a") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toMatch(/^(\.\.\/)*studio\/[^/]+\/\d+\/$/);
    expect(a.dataset["full"]).toMatch(/antarctica/);
    const bare = (await list({ links: undefined })).querySelector("a") as HTMLAnchorElement;
    expect(bare.getAttribute("href")).toBe(bare.dataset["full"]);
  });

  test("an uploaded film joins the viewer set, with its page", async () => {
    withMedia({ films: [buildFilm()] });
    const ul = await list({ film: FILM });
    expect(ul.dataset["film"]).toMatch(/film/);
    expect(ul.dataset["filmPoster"]).toBeTruthy();
    expect(ul.dataset["filmLink"]).toMatch(/\/film\/$/);
    expect((await list({ film: FILM, links: undefined })).hasAttribute("data-film-link")).toBe(
      false,
    );
  });

  test("nested, it leaves the set to the timeline; without links it has no buttons and a default alt", async () => {
    withMedia({ films: [buildFilm()] });
    const ul = await list({ film: FILM, nested: true, links: undefined, alt: undefined });
    expect(ul.hasAttribute("data-gallery")).toBe(false);
    expect(ul.hasAttribute("data-caption")).toBe(false);
    expect(ul.hasAttribute("data-film")).toBe(false);
    expect(ul.querySelector(".tile-acts")).toBeNull();
    expect(ul.querySelector("a")?.hasAttribute("data-link")).toBe(false);
    expect(ul.querySelector("img:not(.pic-blur)")?.getAttribute("alt")).toBe(
      fill("gallery.alt", { caption: filmed.title, n: 2 }),
    );
  });
});
