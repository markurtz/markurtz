// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The map's data: pins and how their place is known, the parts of countries with a pin, the
// pins in a dragged box, and the map's look for each theme: a base that needs no network, and
// street detail laid on.
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/page/api.ts";
import { changeOf, layOver } from "../../../../../src/page/places/model.ts";
import {
  type Countries,
  inRing,
  pinData,
  spotOf,
  stacksOf,
  pinsInBox,
  pinsOf,
  visitedOf,
} from "../../../../../src/page/views/map/pins.ts";
import {
  colorsNow,
  DARK,
  LIGHT,
  mapStyle,
  STREETS,
  streetLayers,
  TILES,
} from "../../../../../src/site/panel/map/style.ts";
import { picture, stack } from "../../../../helpers/page.ts";

const at = (name: string, lat?: number, lon?: number): Picture => {
  const p = picture(stack(name, "2024-12-24 10:00:00"), "local");
  return {
    ...p,
    facts: {
      ...p.facts,
      ...(lat === undefined ? {} : { lat }),
      ...(lon === undefined ? {} : { lon }),
    },
  };
};

const square = (x: number, y: number) => [
  [x, y],
  [x + 1, y],
  [x + 1, y + 1],
  [x, y + 1],
  [x, y],
];
const COUNTRIES: Countries = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { name: "Two parts" },
      geometry: { type: "MultiPolygon", coordinates: [[square(0, 0)], [square(10, 10)]] },
    },
    {
      type: "Feature",
      properties: { name: "Empty" },
      geometry: { type: "MultiPolygon", coordinates: [[square(20, 20)], []] },
    },
  ],
};

/** Where a pin falls on a stand-in screen: four pixels a degree east. */
const onScreen = (p: { lon: number }) => ({ x: p.lon * 4, y: 10 });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the map's data", { tags: ["smoke"] }, () => {
  test("pins known from the file, estimated, or moved by hand and not saved", () => {
    const [f, s, t, c, n] = [at("f.jpg", 1, 2), at("s.jpg"), at("t.jpg"), at("c.jpg"), at("n.jpg")];
    const suggested = {
      ...changeOf("fill", "Place", [s as Picture], { lat: "3", lon: "4" }),
      source: "suggestion" as const,
      reason: "Timeline",
    };
    const taken = {
      ...changeOf("fill", "Place", [t as Picture], { lat: "7", lon: "8" }),
      source: "suggestion" as const,
    };
    const changed = changeOf("place", "Place", [c as Picture], { lat: "5", lon: "6" });
    const laid = layOver([f, s, t, c, n] as Picture[], [suggested, taken, changed]);
    // An accepted suggestion is a move, waiting to be saved like one by hand.
    const pins = pinsOf(laid, (id) => id === taken.id);
    expect(pins).toEqual([
      { id: f?.id, lat: 1, lon: 2, kind: "known" },
      {
        id: s?.id,
        lat: 3,
        lon: 4,
        kind: "estimated",
        change: suggested.id,
        reason: "Timeline",
      },
      { id: t?.id, lat: 7, lon: 8, kind: "moved", change: taken.id },
      { id: c?.id, lat: 5, lon: 6, kind: "moved", change: changed.id },
    ]);
    expect(pinsOf(laid)[2]?.kind).toBe("estimated");
    expect(pinData(pins.slice(0, 2), new Set([f?.id as string])).features).toEqual([
      {
        type: "Feature",
        properties: { id: f?.id, kind: "known", image: "pin-known-picked", here: 1 },
        geometry: { type: "Point", coordinates: [2, 1] },
      },
      {
        type: "Feature",
        properties: { id: s?.id, kind: "estimated", image: "pin-estimated", here: 1 },
        geometry: { type: "Point", coordinates: [4, 3] },
      },
    ]);
  });

  test("pins on one spot say how many they are", () => {
    const spot = { lat: 1, lon: 2, kind: "known" as const };
    const stacked = [
      { id: "a", ...spot },
      { id: "b", ...spot },
      { id: "c", lat: 3, lon: 4, kind: "known" as const },
    ];
    expect(pinData(stacked, new Set()).features.map((f) => f.properties.here)).toEqual([2, 2, 1]);
    expect(
      stacksOf(stacked)
        .get(spotOf(spot))
        ?.map((p) => p.id),
    ).toEqual(["a", "b"]);
  });

  test("tints only the parts with a pin", () => {
    expect(inRing(0.5, 0.5, square(0, 0))).toBe(true);
    expect(inRing(2, 0.5, square(0, 0))).toBe(false);
    expect(inRing(0, 0, [])).toBe(false);
    const visited = visitedOf(COUNTRIES, [{ id: "x", lat: 10.5, lon: 10.5, kind: "known" }]);
    expect(visited.features).toEqual([
      expect.objectContaining({
        properties: { name: "Two parts" },
        geometry: { type: "MultiPolygon", coordinates: [[square(10, 10)]] },
      }),
    ]);
    // A pin in a part's box but outside its shape tints nothing.
    const L = [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
    ];
    const ell: Countries = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { name: "L" },
          geometry: { type: "MultiPolygon", coordinates: [[L]] },
        },
      ],
    };
    expect(visitedOf(ell, [{ id: "x", lat: 1.5, lon: 1.5, kind: "known" }]).features).toEqual([]);
  });

  test("the pins in a box, its corners either way", () => {
    const pins = [
      { id: "in", lat: 0, lon: 0, kind: "known" as const },
      { id: "out", lat: 0, lon: 50, kind: "known" as const },
    ];
    expect(pinsInBox(pins, { x0: 20, y0: 20, x1: -5, y1: 0 }, onScreen)).toEqual(["in"]);
  });

  test("the look of each theme: everything to draw from the app, street detail laid on", () => {
    expect(colorsNow()).toBe(LIGHT);
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("dark") }));
    expect(colorsNow()).toBe(DARK);
    // The site's own switch wins over the system's.
    const dataset: Record<string, string> = { theme: "light" };
    vi.stubGlobal("document", { documentElement: { dataset } });
    expect(colorsNow()).toBe(LIGHT);
    dataset["theme"] = "dark";
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(colorsNow()).toBe(DARK);
    vi.unstubAllGlobals();
    const style = mapStyle(DARK);
    expect(style.layers.map((l) => l.id)).toEqual([
      "bg",
      "land",
      "visited",
      "borders",
      "track-line",
      "track-points",
      "on-track",
      "clusters",
      "counts",
      "points",
      "chosen",
      "dragging",
    ]);
    // Nothing in the base comes from the network but the cluster counts' glyphs.
    expect(Object.values(style.sources).map((s) => s.type)).toEqual(
      Array.from({ length: 8 }, () => "geojson"),
    );
    expect(style.layers[0]).toMatchObject({ paint: { "background-color": DARK.bg } });
    expect(style.layers.find((l) => l.id === "dragging")).toMatchObject({
      paint: { "icon-opacity": 0.8 },
    });
    expect(STREETS).toEqual({ type: "vector", url: TILES });
    expect(streetLayers(LIGHT).map((l) => l.id)).toEqual([
      "water",
      "buildings",
      "roads",
      "road-names",
      "towns",
    ]);
  });
});
