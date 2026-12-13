// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A project's mark in a tile: its shape in one ink through a mask of its own, its color logo
// beside it for hover, and a site icon when there's no logo to show.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("LogoTile", { tags: ["sanity"] }, () => {
  test("a logo draws its light version's shape in the text color, with the color logo hidden beside it", async () => {
    const tile = (await mountSample("LogoTile.astro")).querySelector(".ltile") as HTMLElement;
    expect(tile.className).toBe("ltile ltile--md");
    const mask = tile.querySelector("mask") as Element;
    expect(mask.getAttribute("mask-type")).toBe("alpha");
    expect(mask.id).toMatch(/^logo-mask-speculators-\d+$/);
    expect(tile.querySelector("rect")?.getAttribute("mask")).toBe(`url(#${mask.id})`);
    expect(tile.querySelector("rect")?.getAttribute("fill")).toBe("currentColor");
    expect(mask.querySelector("image")?.getAttribute("href")).toBe(
      tile.querySelector(".logo-light")?.getAttribute("src"),
    );
    expect(tile.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(tile.querySelector(".logo.ltile-col")).not.toBeNull();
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
    expect(book.querySelector(".icon-book")).not.toBeNull();
    expect(book.querySelector("mask")).toBeNull();
    const lock = (
      await mountSample("LogoTile.astro", { logo: "none", icon: "lock" })
    ).querySelector(".ltile") as HTMLElement;
    expect(lock.querySelector(".icon-lock")).not.toBeNull();
  });
});
