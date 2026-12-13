// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A project's logo: both versions when it has a dark one, one inverted version when it doesn't,
// sized from the file's shape, and nothing for a project marked "none".
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("Logo", { tags: ["sanity"] }, () => {
  test("a logo with a dark version shows both, as decoration", async () => {
    const el = (await mountSample("Logo.astro")).querySelector(".logo") as HTMLElement;
    expect(el.classList.contains("logo--invert")).toBe(false);
    const imgs = [...el.querySelectorAll("img")];
    expect(imgs.map((i) => i.className)).toEqual(["logo-light", "logo-dark"]);
    expect(
      imgs.every((i) => i.getAttribute("alt") === "" && i.getAttribute("height") === "24"),
    ).toBe(true);
    expect(Number(imgs[0]?.getAttribute("width"))).toBeGreaterThan(0);
  });

  test("a logo with only a light version inverts on dark", async () => {
    const el = (await mountSample("Logo.astro", { name: "sparsify", cls: "x" })).querySelector(
      ".logo",
    ) as HTMLElement;
    expect(el.className).toBe("logo logo--invert x");
    expect(el.querySelectorAll("img")).toHaveLength(1);
  });

  test("a project marked none has no logo", async () => {
    expect((await mountSample("Logo.astro", { name: "none" })).querySelector(".logo")).toBeNull();
  });
});
