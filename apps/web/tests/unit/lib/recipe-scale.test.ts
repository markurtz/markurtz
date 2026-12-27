// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  clampScale,
  parseScale,
  plain,
  scaleCount,
  scaleForServings,
} from "../../../src/lib/recipe-scale";

describe("a recipe's scale as someone types it", { tags: ["sanity"] }, () => {
  test.each([
    ["1.5", 1.5],
    [" 3 ", 3],
    [".5", 0.5],
    ["1,5", 1.5],
    ["3/4", 0.75],
    ["1 1/2", 1.5],
    ["1-1/2", 1.5],
    ["2x", 2],
    ["2 ×", 2],
    ["x3", 3],
    ["1.5X", 1.5],
    ["½", 0.5],
    ["1½", 1.5],
    ["1 ¾", 1.75],
  ])("a box reads %j as %d", (text, n) => {
    // Servings of a recipe that makes one are the number itself.
    expect(scaleForServings(text, 1)).toBeCloseTo(n);
  });

  test.each(["", "x", "abc", "0", "-2", "1/0", "1..5", "2 cups", "1/2/3"])(
    "a box gives nothing for %j",
    (text) => {
      expect(scaleForServings(text, 1)).toBeUndefined();
      expect(parseScale(text)).toBeUndefined();
    },
  );

  test("parseScale holds a typed scale to the range the page offers", () => {
    expect(parseScale("1 1/2")).toBe(1.5);
    expect(parseScale("100")).toBe(20);
    expect(parseScale("0.01")).toBe(0.1);
    expect(parseScale("lots")).toBeUndefined();
  });

  test("scaleForServings turns servings into a scale of the recipe's own", () => {
    expect(scaleForServings("6", 4)).toBe(1.5);
    expect(scaleForServings("2", 4)).toBe(0.5);
    expect(scaleForServings("12", 24)).toBe(0.5);
    expect(scaleForServings("1000", 4)).toBe(20);
    expect(scaleForServings("six", 4)).toBeUndefined();
    expect(scaleForServings("6", 0)).toBeUndefined();
  });

  test("clampScale always lands in the range", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e6, noNaN: true }), (n) => {
        const k = clampScale(n);
        expect(k).toBeGreaterThanOrEqual(0.1);
        expect(k).toBeLessThanOrEqual(20);
      }),
    );
  });

  test("plain writes a box's number with at most two decimals", () => {
    expect(plain(1)).toBe("1");
    expect(plain(1.5)).toBe("1.5");
    expect(plain(4 / 3)).toBe("1.33");
    expect(plain(0.1 + 0.2)).toBe("0.3");
  });

  test("scaleCount scales a servings fact that starts with a number and leaves the rest", () => {
    expect(scaleCount("4", 1.5)).toBe("6");
    expect(scaleCount("4", 0.5)).toBe("2");
    expect(scaleCount("3", 0.5)).toBe("1.5");
    expect(scaleCount("24 cookies", 0.5)).toBe("12 cookies");
    expect(scaleCount("24 cookies", 1.3)).toBe("31 cookies");
    expect(scaleCount("About 1 cup", 2)).toBe("About 2 cups");
    expect(scaleCount("One 12-inch flatbread", 2)).toBe("One 12-inch flatbread");
    expect(scaleCount("4", 1)).toBe("4");
  });

  test("scaleCount scales fractions, mixed numbers and ranges whole", () => {
    expect(scaleCount("2 1/4 cups", 2)).toBe("4 1/2 cups");
    expect(scaleCount("3/4 cup", 2)).toBe("1 1/2 cups");
    expect(scaleCount("About 1/2 cup", 0.5)).toBe("About 1/4 cup");
    expect(scaleCount("About 1 1/2 cups", 2)).toBe("About 3 cups");
    expect(scaleCount("4 to 6 generous servings, built for leftovers", 2)).toBe(
      "8 to 12 generous servings, built for leftovers",
    );
    expect(scaleCount("4-6", 0.5)).toBe("2-3");
    expect(scaleCount("About 6 dozen ravioli", 0.5)).toBe("About 3 dozen ravioli");
    expect(scaleCount("Enough for about 6 dozen ravioli", 2)).toBe(
      "Enough for about 12 dozen ravioli",
    );
    expect(scaleCount("one 1½ lb loaf", 2)).toBe("one 1½ lb loaf");
  });

  test("scaleCount names one of a thing in the plural once it grows past one", () => {
    expect(scaleCount("1 flatbread (12-inch)", 2)).toBe("2 flatbreads (12-inch)");
    expect(scaleCount("1 loaf (1½ lb)", 2)).toBe("2 loaves (1½ lb)");
    expect(scaleCount("1 loaf (1½ lb)", 1.5)).toBe("1.5 loaves (1½ lb)");
    expect(scaleCount("About 1 batch", 3)).toBe("About 3 batches");
    expect(scaleCount("1 pastry", 2)).toBe("2 pastries");
    // One that stays one, or shrinks, keeps its word; so does a count that never was one.
    expect(scaleCount("1 loaf (1½ lb)", 1)).toBe("1 loaf (1½ lb)");
    expect(scaleCount("1 loaf (1½ lb)", 0.5)).toBe("0.5 loaf (1½ lb)");
    expect(scaleCount("2 loaves", 2)).toBe("4 loaves");
    expect(scaleCount("1", 2)).toBe("2");
  });

  test("scaleCount keeps eighths for a fraction written with spaces", () => {
    // A fraction written with spaces is read whole, and halves and quarters keep their eighths.
    expect(scaleCount("3 / 4 cup", 2)).toBe("1 1/2 cups");
    expect(scaleCount("2 1/4 cups", 0.5)).toBe("1 1/8 cups");
    // Fractions stay at any size; a plain count rounds whole once it's large.
    expect(scaleCount("6 1/4 cups", 2)).toBe("12 1/2 cups");
    expect(scaleCount("About 5 cups", 2.5)).toBe("About 12 1/2 cups");
    expect(scaleCount("5 servings", 2.5)).toBe("13 servings");
    expect(scaleCount("About 1/2 cup", 0.25)).toBe("About 1/8 cup");
    expect(scaleCount("About 1/2 cup", 0.1)).toBe("About 1/8 cup");
  });
});
