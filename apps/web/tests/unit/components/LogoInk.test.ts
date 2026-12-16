// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A logo in one ink: its shape as an alpha mask over the text color.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("LogoInk", { tags: ["sanity"] }, () => {
  test("masks the text color with the logo's shape, under an id of its own", async () => {
    const svg = (await mountSample("LogoInk.astro")).querySelector("svg") as SVGElement;
    expect(svg.getAttribute("class")).toBe("ltile-ink");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const mask = svg.querySelector("mask") as Element;
    expect(mask.getAttribute("mask-type")).toBe("alpha");
    expect(mask.querySelector("image")?.getAttribute("href")).toMatch(/speculators-ink/);
    expect(svg.querySelector("rect")?.getAttribute("mask")).toBe(`url(#${mask.id})`);
  });

  test("a project marked none draws nothing", async () => {
    expect((await mountSample("LogoInk.astro", { logo: "none" })).querySelector("svg")).toBeNull();
  });

  test("takes the class its place gives it", async () => {
    const svg = (await mountSample("LogoInk.astro", { cls: "hm-logo" })).querySelector("svg");
    expect(svg?.getAttribute("class")).toBe("hm-logo");
  });
});
