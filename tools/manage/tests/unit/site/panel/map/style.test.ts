// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The map's look for each theme: a base that needs no network, street detail laid on it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  mapStyle,
  STREETS,
  streetLayers,
  useMapColors,
} from "../../../../../src/site/panel/map/style.ts";

/** The colors a map drawn now takes. */
const colors = () => {
  const hook = renderHook(useMapColors);
  const now = hook.result.current;
  hook.unmount();
  return now;
};

/** The colors under the site's own switch, set to a theme. */
const themed = (theme: "light" | "dark") => {
  document.documentElement.dataset["theme"] = theme;
  return colors();
};

const TILES = "https://tiles.openfreemap.org/planet";

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset["theme"];
});

describe("the map's look", { tags: ["smoke"] }, () => {
  test("uses only colors the site's palette holds", () => {
    const tokens = readFileSync(
      join(import.meta.dirname, "../../../../../../../packages/tokens/src/tokens.css"),
      "utf8",
    );
    const palette = new Set(
      [...tokens.matchAll(/--palette-[\w-]+:\s*(#[0-9a-f]{6})/g)].map((m) => m[1]),
    );
    const used = [...Object.values(themed("light")), ...Object.values(themed("dark"))];
    expect(used.filter((color) => !palette.has(color))).toEqual([]);
  });

  test("follows the site's theme switch, else the system's", () => {
    const [light, dark] = [themed("light"), themed("dark")];
    expect([light.bg, dark.bg]).toEqual(["#f8fafc", "#0b1220"]);
    delete document.documentElement.dataset["theme"];
    vi.stubGlobal("matchMedia", undefined);
    expect(colors()).toEqual(light);
    let system = true;
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: system && q.includes("dark"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    expect(colors()).toEqual(dark);
    // The site's switch goes over the system's.
    expect(themed("light")).toEqual(light);
    system = false;
    expect(themed("dark")).toEqual(dark);
  });

  test("draws everything from the tool, and lays street detail on", () => {
    const style = mapStyle(themed("dark"));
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
    expect(style.layers[0]).toMatchObject({ paint: { "background-color": "#0b1220" } });
    expect(STREETS).toEqual({ type: "vector", url: TILES });
    expect(streetLayers(themed("light")).map((l) => l.id)).toEqual([
      "water",
      "buildings",
      "roads",
      "road-names",
      "towns",
    ]);
  });
});
