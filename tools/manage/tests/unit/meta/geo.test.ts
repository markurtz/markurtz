// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The country outlines as places: the one a point is in, and each one's middle to pick.
import { describe, expect, test } from "vitest";
import { type Outline, regionAt, regionsOf } from "../../../src/meta/geo.ts";

/** A box, as one ring of [lon, lat]. */
const box = (w: number, s: number, e: number, n: number): [number, number][] => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];

const OUTLINES = [
  { n: "Islands", p: [box(0, 0, 1, 1), box(10, 10, 14, 14)] },
  { n: "Nowhere", p: [] },
] as unknown as Outline[];

describe("outlines", { tags: ["sanity"] }, () => {
  test("the one a point is in, none at sea", () => {
    expect(regionAt(OUTLINES, { lat: 12, lon: 12 })).toBe("Islands");
    expect(regionAt(OUTLINES, { lat: 5, lon: 5 })).toBeUndefined();
    // A country inside another is in both outlines: the smaller one names the point.
    const nested = [
      { n: "Outer", p: [box(20, 20, 30, 30)] },
      { n: "Inner", p: [box(24, 24, 26, 26)] },
      { n: "Empty", p: [[]] },
    ] as unknown as Outline[];
    expect(regionAt(nested, { lat: 25, lon: 25 })).toBe("Inner");
    expect(regionAt(nested.toReversed(), { lat: 25, lon: 25 })).toBe("Inner");
    expect(regionAt(nested, { lat: 21, lon: 21 })).toBe("Outer");
    // A ring with no points is no place to pick.
    expect(regionsOf(nested).map((r) => r.name)).toEqual(["Outer", "Inner"]);
  });

  test("each is put at the middle of its biggest ring; one with no rings is none", () => {
    expect(regionsOf(OUTLINES)).toEqual([{ name: "Islands", lat: 12, lon: 12 }]);
  });
});
