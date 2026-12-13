// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The switch between Blog's three lists: Posts, Explainers and Notes, the one showing marked.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("BlogSwitch", { tags: ["sanity"] }, () => {
  test("links the three lists and marks the one showing", async () => {
    const links = [...(await mountSample("BlogSwitch.astro")).querySelectorAll(".view-switch a")];
    expect(
      links.map((a) => [
        a.textContent?.trim(),
        a.getAttribute("href"),
        a.getAttribute("aria-current"),
      ]),
    ).toEqual([
      ["Posts", "../../blog/", null],
      ["Explainers", "../../blog/explainers/", "page"],
      ["Notes", "../../blog/notes/", null],
    ]);
  });
});
