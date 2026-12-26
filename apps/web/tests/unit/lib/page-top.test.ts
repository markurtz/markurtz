// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// How a page opens: its covers from its record, the slideshow after its first picture, its layout.
import { describe, expect, test } from "vitest";
import { coverKeys, hasMore, slidesOf, topMode } from "../../../src/lib/page-top";

const PATH = "studio/albums/antarctica";

describe("page top", { tags: ["sanity"] }, () => {
  test("covers the record shows as pictures, in the top's order", () => {
    // The record holds photo 1 and the film 2.
    expect(coverKeys(PATH, [2, 1, 9])).toEqual([`${PATH}/01`]);
    expect(coverKeys(PATH)).toEqual([]);
    expect(coverKeys("studio/albums/none-such", [1])).toEqual([]);
  });

  test("the slideshow is the other covers; with no first picture there is none", () => {
    expect(slidesOf(PATH, [1], `${PATH}/01`)).toEqual([]);
    expect(slidesOf(PATH, [1], "site/avatar")).toEqual([`${PATH}/01`]);
    expect(slidesOf(PATH, [1], undefined)).toEqual([]);
  });

  test("more than the top shows: anything past its covers and first picture", () => {
    expect(hasMore(PATH, [1], `${PATH}/01`)).toBe(true);
    expect(hasMore(PATH, [1], `${PATH}/02`)).toBe(false);
    expect(hasMore(PATH, undefined, undefined)).toBe(true);
    expect(hasMore("studio/albums/none-such", [], undefined)).toBe(false);
  });

  test("the document's layout, else the type's; a film top falls back", () => {
    expect(topMode("side", "behind")).toBe("side");
    expect(topMode("plain", "behind")).toBe("plain");
    expect(topMode(undefined, "side")).toBe("side");
    expect(topMode("film", "behind")).toBe("behind");
  });
});
