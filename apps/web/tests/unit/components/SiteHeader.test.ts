// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The header: the current section marked in the links and the menu, the
// theme switch and the menu button.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("SiteHeader", { tags: ["sanity"] }, () => {
  test("marks the current section and page in both lists", async () => {
    const h = (await mountSample("SiteHeader.astro", {}, "professional/software/")).querySelector(
      "header",
    ) as HTMLElement;
    const here = [...h.querySelectorAll('[aria-current="page"]')] as HTMLElement[];
    // The section's link, and the page under its arrow, in the bar and in the menu.
    expect(here.map((a) => a.getAttribute("href"))).toEqual([
      "../../professional/",
      "../../professional/software/",
      "../../professional/",
      "../../professional/software/",
    ]);
    expect(h.querySelector("[data-theme-toggle]")?.getAttribute("aria-label")).toBe(
      t("theme.system"),
    );
    expect(h.querySelector(".menu-btn")?.getAttribute("aria-label")).toBe(t("menu.open"));
    // a labeled popover needs a role, or the label is dropped
    expect(h.querySelector("#menu")?.getAttribute("role")).toBe("dialog");
    expect(h.querySelector("#menu")?.getAttribute("aria-label")).toBe(t("menu.name"));
  });

  test("a page outside the sections marks none", async () => {
    expect(
      (await mountSample("SiteHeader.astro", { current: "" })).querySelector(
        '[aria-current="page"]',
      ),
    ).toBeNull();
  });
});
