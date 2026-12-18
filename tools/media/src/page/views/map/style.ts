// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map's look, after the site's Studio map: the page's own background, faint country shapes
 * with hairline borders, the parts with pictures tinted teal, and ink count pins ringed in teal
 * that merge until zoomed. Past city level, street detail fades in (water, roads, buildings and
 * names, from OpenFreeMap's free tiles) for placing a picture exactly. The canvas can't read CSS
 * variables, so the brand's colors are written here for each theme.
 *
 * @module
 */

import type { StyleSpecification } from "maplibre-gl";

/** OpenFreeMap's vector tiles and fonts: free, no key. */
export const TILES = "https://tiles.openfreemap.org/planet";
export const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

/** The zoom past which street detail shows, faded in over two levels. */
export const STREETS_FROM = 10;

/** The brand's colors, for one theme (from the tokens: slate, navy, teal, amber). */
export interface MapColors {
  readonly bg: string;
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  readonly teal: string;
  readonly amber: string;
}

/** The light theme's colors. */
export const LIGHT: MapColors = {
  bg: "#f8fafc",
  ink: "#121b30",
  muted: "#64748b",
  line: "#e2e8f0",
  teal: "#2f8c87",
  amber: "#86590a",
};

/** The dark theme's colors. */
export const DARK: MapColors = {
  bg: "#0b1220",
  ink: "#edeef1",
  muted: "#94a3b8",
  line: "#24314a",
  teal: "#7ccbc6",
  amber: "#e3b45a",
};

/** The colors for the theme the window shows now. */
export const colorsNow = (): MapColors =>
  globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? DARK : LIGHT;

/** An opacity that fades in over two zoom levels from `from`. */
const fadeIn = (from: number, to = 1): ["interpolate", ["linear"], ["zoom"], ...number[]] => [
  "interpolate",
  ["linear"],
  ["zoom"],
  from,
  0,
  from + 2,
  to,
];

/** The map's style: the site's outlines under OpenFreeMap's street detail. */
export const mapStyle = (c: MapColors): StyleSpecification => ({
  version: 8,
  glyphs: GLYPHS,
  sources: {
    streets: { type: "vector", url: TILES },
    countries: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    visited: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": c.bg } },
    {
      id: "land",
      type: "fill",
      source: "countries",
      paint: { "fill-color": c.ink, "fill-opacity": 0.05 },
    },
    {
      id: "visited",
      type: "fill",
      source: "visited",
      paint: { "fill-color": c.teal, "fill-opacity": 0.11 },
    },
    {
      id: "borders",
      type: "line",
      source: "countries",
      paint: { "line-color": c.ink, "line-opacity": 0.38, "line-width": 0.8 },
    },
    {
      id: "water",
      type: "fill",
      source: "streets",
      "source-layer": "water",
      minzoom: STREETS_FROM,
      paint: { "fill-color": c.teal, "fill-opacity": fadeIn(STREETS_FROM, 0.12) },
    },
    {
      id: "buildings",
      type: "fill",
      source: "streets",
      "source-layer": "building",
      minzoom: 14,
      paint: { "fill-color": c.ink, "fill-opacity": fadeIn(14, 0.06) },
    },
    {
      id: "roads",
      type: "line",
      source: "streets",
      "source-layer": "transportation",
      minzoom: STREETS_FROM,
      paint: {
        "line-color": c.muted,
        "line-opacity": fadeIn(STREETS_FROM, 0.6),
        "line-width": ["interpolate", ["linear"], ["zoom"], STREETS_FROM, 0.4, 16, 2.4],
      },
    },
    {
      id: "road-names",
      type: "symbol",
      source: "streets",
      "source-layer": "transportation_name",
      minzoom: 14,
      layout: {
        "symbol-placement": "line",
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
      },
      paint: { "text-color": c.muted, "text-halo-color": c.bg, "text-halo-width": 1.2 },
    },
    {
      id: "towns",
      type: "symbol",
      source: "streets",
      "source-layer": "place",
      minzoom: 6,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 6, 10, 14, 14],
      },
      paint: {
        "text-color": c.muted,
        "text-halo-color": c.bg,
        "text-halo-width": 1.2,
        "text-opacity": fadeIn(6),
      },
    },
  ],
});
