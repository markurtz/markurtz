// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Pins as the map's data, each with its image and how many share its spot, and a path as lines.
import { describe, expect, test } from "vitest";
import { lineData, mainOf, type Pin, pinData } from "../../../../../src/site/panel/map/pins.ts";

const MAIN_KM = 500;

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
    // A stack split between the picked and the rest says its whole count on both.
    const all = [
      { id: "a", lat: 1, lon: 2, kind: "known" as const },
      { id: "b", lat: 1, lon: 2, kind: "known" as const },
      { id: "c", lat: 1, lon: 2, kind: "known" as const },
    ];
    const picked = new Set(["b"]);
    expect(pinData([all[1] as Pin], picked, all).features[0]?.properties.here).toBe(3);
    expect(
      pinData([all[0] as Pin, all[2] as Pin], picked, all).features.map((f) => f.properties.here),
    ).toEqual([3, 3]);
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
    // One point with hours on both sides of it is no line.
    expect(
      lineData([
        [0, 1, 2],
        [5 * H, 3, 4],
        [6 * H, 3.1, 4.1],
      ]).features.map((f) => f.geometry.coordinates.length),
    ).toEqual([2]);
  });
});

/** A pin from its file. */
const at = (id: string, lat: number, lon: number) => ({ id, lat, lon, kind: "known" as const });

describe("the main group", { tags: ["smoke"] }, () => {
  test("is what the map fits; pins far from it are listed apart", () => {
    const ice = [at("a", -64.8, -63.5), at("b", -64.9, -62.6), at("c", -62.2, -58.9)];
    const paris = at("p", 48.85, 2.35);
    expect(mainOf([...ice, paris])).toEqual({ main: ice, far: [paris] });
    expect(MAIN_KM).toBe(500);
  });
  test("holds together across the date line", () => {
    const fiji = [at("a", -17.7, 179.6), at("b", -17.2, -179.4), at("c", -16.9, 179.9)];
    const london = at("l", 51.5, -0.1);
    expect(mainOf([...fiji, london])).toEqual({ main: fiji, far: [london] });
    const west = [at("a", -17.2, -179.4), at("b", -17.7, 179.6), at("c", -17, -179.8)];
    expect(mainOf([...west, london])).toEqual({ main: west, far: [london] });
  });

  test("is every pin when too few, or when no group holds most", () => {
    const two = [at("a", 0, 0), at("b", 50, 50)];
    expect(mainOf(two)).toEqual({ main: two, far: [] });
    const spread = [at("a", 0, 0), at("b", 40, 40), at("c", -40, 100), at("d", 60, -100)];
    expect(mainOf(spread)).toEqual({ main: spread, far: [] });
  });
});
