// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A project's logo in its own colors, placed in the same square as its ink shape, and nothing for
// a one-color logo or a project marked "none".
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("Logo", { tags: ["sanity"] }, () => {
  test("a logo with colors shows its color file in the shared square, as decoration", async () => {
    const el = (await mountSample("Logo.astro", { cls: "x" })).querySelector("svg") as SVGElement;
    expect(el.getAttribute("class")).toBe("logo x");
    expect(el.getAttribute("viewBox")).toBe("0 0 130 130");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    const image = el.querySelector("image") as Element;
    expect(image.getAttribute("href")).toMatch(/speculators-color/);
    expect(Number(image.getAttribute("width"))).toBeGreaterThan(0);
  });

  test("a one-color logo and a project marked none show nothing", async () => {
    const found = await Promise.all(
      ["guidellm", "none"].map(async (name) =>
        (await mountSample("Logo.astro", { name })).querySelector("svg"),
      ),
    );
    expect(found).toEqual([null, null]);
  });
});
