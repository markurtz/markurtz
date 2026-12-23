// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map's look, after the site's Studio map: the page's own background, faint country shapes
 * with hairline borders, the parts with pictures tinted teal, and ink count pins ringed in teal
 * that merge until zoomed. Everything the map needs to draw is in the base style, from the app
 * itself, so the map draws with no network. Street detail (water, roads, buildings and names,
 * from OpenFreeMap's free tiles) is laid on top once it loads, fading in past city level for
 * placing a picture exactly. The canvas can't read CSS variables, so the brand's colors are
 * written here for each theme.
 *
 * @module
 */

import type {
  FilterSpecification,
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";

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
  /** The unsaved edits mark's blue. */
  readonly blue: string;
}

/** The light theme's colors. */
export const LIGHT: MapColors = {
  bg: "#f8fafc",
  ink: "#121b30",
  muted: "#64748b",
  line: "#e2e8f0",
  teal: "#2f8c87",
  amber: "#86590a",
  blue: "#4f6fa6",
};

/** The dark theme's colors. */
export const DARK: MapColors = {
  bg: "#0b1220",
  ink: "#edeef1",
  muted: "#94a3b8",
  line: "#24314a",
  teal: "#7ccbc6",
  amber: "#e3b45a",
  blue: "#8fb0e0",
};

/** The colors for the theme shown now: the site's own switch, else the system's. */
export const colorsNow = (): MapColors => {
  const set = globalThis.document?.documentElement.dataset["theme"];
  if (set) return set === "dark" ? DARK : LIGHT;
  return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? DARK : LIGHT;
};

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

/** An empty set of map features, for a source filled later. */
const EMPTY = { type: "FeatureCollection" as const, features: [] };

/** The pins' sources and layers, each kind drawn as its own image (see images.ts). */
export const PIN_LAYERS = ["clusters", "counts", "points", "chosen", "dragging"] as const;

/** The zoom past which the location history's points show as dots on its line. */
export const TRACK_DOTS_FROM = 8;

/** A layer of pins, each drawn as the image its data names, none hidden by another. */
const pinLayer = (
  id: string,
  source: string,
  c: MapColors,
  filter?: FilterSpecification,
): SymbolLayerSpecification => ({
  id,
  type: "symbol",
  source,
  ...(filter ? { filter } : {}),
  layout: {
    "icon-image": ["get", "image"],
    "icon-allow-overlap": true,
    "icon-ignore-placement": true,
    // Pins stacked on one spot say how many they are, beside the top one.
    "text-field": [
      "case",
      [">", ["coalesce", ["get", "here"], 1], 1],
      ["to-string", ["get", "here"]],
      "",
    ],
    "text-font": ["Noto Sans Bold"],
    "text-size": 10,
    "text-offset": [1.5, -1.2],
    "text-allow-overlap": true,
    "text-ignore-placement": true,
  },
  paint: { "text-color": c.ink, "text-halo-color": c.bg, "text-halo-width": 1.5 },
});

/** The location history's layers. */
export const TRACK_LAYERS = ["track-line", "track-points", "on-track"] as const;

/**
 * The map's base style: the background, the site's country outlines, the location history and
 * the pins, all from the app, so it draws with no network. The glyphs (for cluster counts) are
 * the only thing fetched; without them the clusters show as sized circles.
 */
export const mapStyle = (c: MapColors): StyleSpecification => ({
  version: 8,
  glyphs: GLYPHS,
  sources: {
    countries: { type: "geojson", data: EMPTY },
    visited: { type: "geojson", data: EMPTY },
    track: { type: "geojson", data: EMPTY },
    "track-points": { type: "geojson", data: EMPTY },
    "on-track": { type: "geojson", data: EMPTY },
    pins: { type: "geojson", data: EMPTY, cluster: true, clusterRadius: 40, clusterMaxZoom: 14 },
    chosen: { type: "geojson", data: EMPTY },
    dragging: { type: "geojson", data: EMPTY },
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
      id: "track-line",
      type: "line",
      source: "track",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": c.amber, "line-width": 2, "line-opacity": 0.85 },
    },
    {
      id: "track-points",
      type: "circle",
      source: "track-points",
      // Zoomed out the dots would run together: the line alone shows the way.
      minzoom: TRACK_DOTS_FROM,
      paint: {
        "circle-color": c.bg,
        "circle-stroke-color": c.amber,
        "circle-stroke-width": 1.5,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], TRACK_DOTS_FROM, 2, 14, 4],
      },
    },
    {
      id: "on-track",
      type: "circle",
      source: "on-track",
      paint: {
        "circle-color": c.amber,
        "circle-stroke-color": c.bg,
        "circle-stroke-width": 1.5,
        "circle-radius": 4.5,
      },
    },
    {
      id: "clusters",
      type: "circle",
      source: "pins",
      filter: ["has", "point_count"],
      paint: {
        "circle-color": c.ink,
        "circle-stroke-color": c.teal,
        "circle-stroke-width": 2.4,
        "circle-radius": ["step", ["get", "point_count"], 11, 10, 14, 100, 18],
      },
    },
    {
      id: "counts",
      type: "symbol",
      source: "pins",
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-size": 10,
        "text-font": ["Noto Sans Bold"],
        "text-allow-overlap": true,
      },
      paint: { "text-color": c.bg },
    },
    pinLayer("points", "pins", c, ["!", ["has", "point_count"]]),
    pinLayer("chosen", "chosen", c),
    { ...pinLayer("dragging", "dragging", c), paint: { "icon-opacity": 0.8 } },
  ],
});

/** The street detail's source: OpenFreeMap's tiles. */
export const STREETS: SourceSpecification = { type: "vector", url: TILES };

/** The street detail's layers, laid under the location history and the pins. */
export const streetLayers = (c: MapColors): LayerSpecification[] => [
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
];
