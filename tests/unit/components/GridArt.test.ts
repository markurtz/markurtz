// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The pattern that stands in for a project with no photo yet.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";

describe("GridArt", { tags: ["sanity"] }, () => {
  test.each([
    [false, "grid-art"],
    [true, "grid-art grid-art--lg"],
  ])("large %s: one labelled image of the cells asked for", async (large, cls) => {
    const art = (await mountSample("GridArt.astro", { large })).querySelector(
      ".grid-art",
    ) as HTMLElement;
    expect(art.className).toBe(cls);
    expect(art.getAttribute("role")).toBe("img");
    expect(art.querySelectorAll("span")).toHaveLength(12);
  });
});
