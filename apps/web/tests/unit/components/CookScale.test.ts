// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The scale control: ½×, 1× (pressed) and 2×, and a box for any other number.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("CookScale", { tags: ["sanity"] }, () => {
  test("offers three scales with 1× pressed, and a box for any other", async () => {
    const seg = (await mountSample("CookScale.astro")).querySelector(".rc-scale") as HTMLElement;
    expect(seg.getAttribute("aria-label")).toBe(t("recipe.scale"));
    const buttons = [...seg.querySelectorAll("button")];
    expect(
      buttons.map((b) => [b.textContent?.trim(), b.dataset["rcScale"], b.ariaPressed]),
    ).toEqual([
      ["½×", "0.5", "false"],
      ["1×", "1", "true"],
      ["2×", "2", "false"],
    ]);
    expect(seg.querySelector<HTMLInputElement>("[data-rc-scale-in]")?.value).toBe("1");
  });
});
