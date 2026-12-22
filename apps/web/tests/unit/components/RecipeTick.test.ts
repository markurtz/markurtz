// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One ingredient's tick box and words: a label around both, unless the words hold a link, which a
// label may not hold.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("RecipeTick", { tags: ["sanity"] }, () => {
  test("a plain ingredient is a label, so a press on its words ticks the box", async () => {
    const body = await mountSample("RecipeTick.astro");
    const box = body.querySelector<HTMLInputElement>(".rc-tick");
    expect(box?.closest("label.rc-ing")).not.toBeNull();
    expect(box).toHaveAccessibleName("2 cups flour");
  });

  test("a linked ingredient sits in a plain box instead", async () => {
    const body = await mountSample("RecipeTick.astro", { linked: true }, undefined, {
      default: '<input type="checkbox" class="rc-tick" /><span><a href="x/">Pesto</a></span>',
    });
    expect(body.querySelector("label")).toBeNull();
    expect(body.querySelector("div.rc-ing a")?.textContent).toBe("Pesto");
  });
});
