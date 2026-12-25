// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio's map: every country drawn, the visited ones tinted and marked, a pin per place with its
// number of albums, and a skip link to the list.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("StudioMap", { tags: ["sanity"] }, () => {
  test("draws the countries, marks the visited one and pins each place", async () => {
    const fig = (await mountSample("StudioMap.astro")).querySelector("figure") as HTMLElement;
    expect(fig.querySelector(".skip-map")?.getAttribute("href")).toBe("#places-h");
    expect(fig.querySelectorAll(".smap-c").length).toBeGreaterThan(100);
    expect(fig.querySelectorAll(".smap-c--on").length).toBeGreaterThan(0);
    expect(fig.querySelectorAll("[data-map-marker] use")).toHaveLength(9);
    const pins = [...fig.querySelectorAll(".smap-pin")];
    expect(pins.map((p) => p.getAttribute("aria-label"))).toEqual([
      "Rome, Italy, 2 albums",
      "Jordan, 1 album",
    ]);
    expect(pins.map((p) => p.textContent?.trim())).toEqual(["2", "1"]);
    expect(pins[0]?.getAttribute("data-albums")).toBe("a b");
  });

  test("its shapes are defined before they are used, under ids no other map shares", async () => {
    const fig = (await mountSample("StudioMap.astro")).querySelector("figure") as HTMLElement;
    const svg = fig.querySelector("svg") as SVGSVGElement;
    expect(svg.firstElementChild?.tagName.toLowerCase()).toBe("defs");
    const outline = svg.querySelector("defs > path") as SVGPathElement;
    const clip = svg.querySelector("defs > clipPath") as SVGClipPathElement;
    expect(outline.id).toMatch(/^smap-on-\d+$/);
    expect(clip.id).toMatch(/^smap-clip-\d+$/);
    expect(clip.querySelector("use")?.getAttribute("href")).toBe(`#${outline.id}`);
    const uses = [...fig.querySelectorAll("[data-map-marker] use")];
    expect(uses.every((use) => use.getAttribute("href") === `#${outline.id}`)).toBe(true);
    // Shades, when the sample has any, are held in by that clip.
    const clips = [...fig.querySelectorAll(".smap-regions")].map((g) =>
      g.getAttribute("clip-path"),
    );
    expect(clips.every((value) => value === `url(#${clip.id})`)).toBe(true);
  });

  test("with nothing visited, it has no marker", async () => {
    const fig = (await mountSample("StudioMap.astro", { visited: new Map() })) as HTMLElement;
    expect(fig.querySelector("[data-map-marker]")).toBeNull();
    expect(fig.querySelector(".smap-c--on")).toBeNull();
  });
});
