// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Pins as the map's data, each with its image and how many share its spot, and a path as lines.
import { describe, expect, test } from "vitest";
import { lineData, pinData } from "../../../../../src/site/panel/map/pins.ts";

describe("pins and paths", { tags: ["smoke"] }, () => {
  test("pins carry their image, picked or not, and how many share their spot", () => {
    const data = pinData(
      [
        { id: "a", lat: 1, lon: 2, kind: "known" },
        { id: "b", lat: 1, lon: 2, kind: "moved" },
        { id: "c", lat: 3, lon: 4, kind: "guess" },
      ],
      new Set(["b"]),
    );
    expect(data.features.map((f) => [f.properties.id, f.properties.here])).toEqual([
      ["a", 2],
      ["b", 2],
      ["c", 1],
    ]);
    expect(data.features[0]?.properties.image).not.toBe(data.features[1]?.properties.image);
    expect(data.features[2]?.geometry.coordinates).toEqual([4, 3]);
  });

  test("a path is one line, broken where hours pass with no point", () => {
    const H = 3_600_000;
    const lines = lineData([
      [0, 1, 2],
      [H, 1.1, 2.1],
      [5 * H, 3, 4],
      [6 * H, 3.1, 4.1],
    ]);
    expect(lines.features.map((f) => f.geometry.coordinates)).toEqual([
      [
        [2, 1],
        [2.1, 1.1],
      ],
      [
        [4, 3],
        [4.1, 3.1],
      ],
    ]);
    expect(lineData([]).features).toEqual([]);
  });
});
