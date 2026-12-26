// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One ingredient or material in its list: a tick box in a label, or, when its name links to the
// recipe it is, in a plain box with the tick box named by the words.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("CookItem", { tags: ["sanity"] }, () => {
  test("ticks in a label, with its amount, name and note", async () => {
    const box = (await mountSample("CookItem.astro")).querySelector(".rc-ing") as HTMLElement;
    expect(box.tagName).toBe("LABEL");
    expect(box.textContent?.replace(/\s+/g, " ").trim()).toBe("2 cups flour, sifted");
    expect(box.querySelector("input")?.hasAttribute("aria-labelledby")).toBe(false);
    expect(box.querySelector("a")).toBeNull();
    expect(box.querySelector("input")).toHaveAccessibleName(/^2 cups flour/);
  });

  test("a linked one sits in a plain box, and words or optional show as written", async () => {
    const body = await mountSample("CookItem.astro", {
      item: { name: "salsa", words: "a little", optional: true },
      k: 2,
      href: "../salsa/",
    });
    const box = body.querySelector(".rc-ing") as HTMLElement;
    expect(box.tagName).toBe("DIV");
    expect(box.querySelector("input")?.getAttribute("aria-labelledby")).toBe("rc-ing-2");
    expect(box.querySelector("a")?.getAttribute("href")).toBe("../salsa/");
    expect(box.querySelector(".amt")).toBeNull();
    expect(box.textContent).toContain("a little");
    expect(box.textContent).toContain(`(${t("recipe.optional")})`);
  });
});
