// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The map's look for each theme: a base that needs no network, street detail laid on it.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  colorsNow,
  DARK,
  LIGHT,
  mapStyle,
  STREETS,
  streetLayers,
} from "../../../../../src/site/panel/map/style.ts";

const TILES = "https://tiles.openfreemap.org/planet";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the map's look", { tags: ["smoke"] }, () => {
  test("uses only colors the site's palette holds", () => {
    const tokens = readFileSync(
      new URL("../../../../../../../packages/tokens/src/tokens.css", import.meta.url),
      "utf8",
    );
    const palette = new Set(
      [...tokens.matchAll(/--palette-[\w-]+:\s*(#[0-9a-f]{6})/g)].map((m) => m[1]),
    );
    const used = [...Object.values(LIGHT), ...Object.values(DARK)];
    expect(used.filter((color) => !palette.has(color))).toEqual([]);
  });

  test("follows the site's theme switch, else the system's", () => {
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("matchMedia", undefined);
    expect(colorsNow()).toBe(LIGHT);
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("dark") }));
    expect(colorsNow()).toBe(DARK);
    const dataset: Record<string, string> = { theme: "light" };
    vi.stubGlobal("document", { documentElement: { dataset } });
    expect(colorsNow()).toBe(LIGHT);
    dataset["theme"] = "dark";
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(colorsNow()).toBe(DARK);
  });

  test("draws everything from the tool, and lays street detail on", () => {
    const style = mapStyle(DARK);
    expect(style.layers.map((l) => l.id)).toEqual([
      "bg",
      "land",
      "borders",
      "track-line",
      "clusters",
      "counts",
      "points",
      "chosen",
    ]);
    // Nothing in the base comes from the network but the cluster counts' glyphs.
    expect(Object.values(style.sources).map((s) => s.type)).toEqual([
      "geojson",
      "geojson",
      "geojson",
      "geojson",
    ]);
    expect(style.layers[0]).toMatchObject({ paint: { "background-color": DARK.bg } });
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
