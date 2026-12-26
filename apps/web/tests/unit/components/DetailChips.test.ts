// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one row of chips under a details view's title: links where a chip goes somewhere, plain facts
// elsewhere, and nothing at all when there are none.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("DetailChips", { tags: ["sanity"] }, () => {
  test("a chip with somewhere to go is a link; the rest are plain facts", async () => {
    const ul = (await mountSample("DetailChips.astro")).querySelector("ul") as HTMLElement;
    expect(ul.getAttribute("aria-label")).toBe("About this album");
    const chips = [...ul.querySelectorAll(".chip")];
    expect(chips.map((c) => c.tagName)).toEqual(["A", "SPAN", "SPAN"]);
    expect(chips[0]?.getAttribute("href")).toBe("studio/places/united-states/");
    expect(chips[0]?.querySelector("svg")).not.toBeNull();
    expect(chips[1]?.classList.contains("chip--fact")).toBe(true);
    expect(chips[2]?.textContent?.replace(/\s+/g, " ").trim()).toBe("Serves 6");
    expect(chips[2]?.querySelector("[data-rc-serves]")?.textContent).toBe("6");
  });

  test("a chip's tooltip says the plain words; its held mark shows only in the chip", async () => {
    const root = await mountSample("DetailChips.astro", {
      chips: [{ label: "Built", text: "⟦2022⟧ [confirm month]" }],
    });
    const chip = root.querySelector(".chip") as HTMLElement;
    expect(chip.getAttribute("title")).toBe("Built 2022");
    expect(chip.querySelector(".tbd")?.textContent).toBe("2022");
  });

  test("no chips, no row", async () => {
    expect((await mountSample("DetailChips.astro", { chips: [] })).querySelector("ul")).toBeNull();
  });
});
