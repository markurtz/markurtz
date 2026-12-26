// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A project's mark in a tile: its shape in one ink through a mask of its own, its color logo
// beside it for hover (or teal for a one-color logo), and a site icon when there's no logo to show.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("LogoTile", { tags: ["sanity"] }, () => {
  test("a logo draws its shape in the text color, with the color logo hidden beside it", async () => {
    const tile = (await mountSample("LogoTile.astro")).querySelector(".ltile") as HTMLElement;
    expect(tile.className).toBe("ltile ltile--md");
    const mask = tile.querySelector("mask") as Element;
    expect(mask.getAttribute("mask-type")).toBe("alpha");
    expect(mask.id).toMatch(/^logo-mask-speculators-\d+$/);
    expect(tile.querySelector("rect")?.getAttribute("mask")).toBe(`url(#${mask.id})`);
    expect(tile.querySelector("rect")?.getAttribute("fill")).toBe("currentColor");
    expect(mask.querySelector("image")?.getAttribute("href")).toMatch(/speculators-ink/);
    expect(tile.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(tile.querySelector(".logo.ltile-col")).not.toBeNull();
  });

  test("a one-color logo has no color logo and is marked to turn teal", async () => {
    const tile = (await mountSample("LogoTile.astro", { logo: "sparseml" })).querySelector(
      ".ltile",
    ) as HTMLElement;
    expect(tile.className).toBe("ltile ltile--md ltile--mono");
    expect(tile.querySelector("mask")).not.toBeNull();
    expect(tile.querySelector(".logo")).toBeNull();
  });

  test("an accent logo keeps its ink and lays its colored parts over it", async () => {
    const tile = (await mountSample("LogoTile.astro", { logo: "guidellm" })).querySelector(
      ".ltile",
    ) as HTMLElement;
    expect(tile.className).toBe("ltile ltile--md ltile--accent");
    expect(tile.querySelector("mask")).not.toBeNull();
    expect(tile.querySelector(".logo")?.classList.contains("logo--accent")).toBe(true);
    expect(tile.querySelector(".logo image")?.getAttribute("href")).toMatch(/guidellm-accent/);
  });

  test("two tiles on one page get masks of their own", async () => {
    const one = (await mountSample("LogoTile.astro")).querySelector("mask")?.id;
    const two = (await mountSample("LogoTile.astro", { size: "lg", cls: "x" })).querySelector(
      ".ltile",
    ) as HTMLElement;
    expect(two.className).toBe("ltile ltile--lg x");
    expect(two.querySelector("mask")?.id).toMatch(/^logo-mask-speculators-\d+$/);
    expect(typeof one).toBe("string");
  });

  test("no logo shows a site icon: the book by default, or the one asked for", async () => {
    const book = (await mountSample("LogoTile.astro", { logo: "none" })).querySelector(
      ".ltile",
    ) as HTMLElement;
    expect(book.className).toBe("ltile ltile--md ltile--icon");
    // It shows at 22 px, so it is the medium drawing, in the page and not from the small sprite.
    const drawn = book.querySelector(".icon-book");
    expect(drawn?.getAttribute("width")).toBe("28");
    expect(drawn?.querySelector("use")).toBeNull();
    expect(book.querySelector("mask")).toBeNull();
    const lock = (
      await mountSample("LogoTile.astro", { logo: "none", icon: "lock" })
    ).querySelector(".ltile") as HTMLElement;
    expect(lock.querySelector(".icon-lock")).not.toBeNull();
  });
});
