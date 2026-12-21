// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's map, drawn by the site: Natural Earth's public domain country outlines
 * (src/assets/map/countries.json, cut down from the 1:50m set), in Miller's projection, as SVG paths
 * simplified for each view. Only the parts of a country with a pin are tinted, so a week in Paris
 * doesn't color French Guiana. Nothing is fetched from another site, at build or in the browser.
 *
 * @module
 */

import outlines from "../assets/map/countries.json";
import type { Pin } from "./places";

/** One country's outline: its name and its polygons' outer rings, as [lon, lat] pairs. */
interface Outline {
  readonly n: string;
  readonly p: readonly (readonly (readonly [number, number])[])[];
}

/** The site's names for countries Natural Earth names otherwise. */
const ALIASES: Record<string, string> = { "United States": "United States of America" };

/** The world's width in map units; the height follows from the projection. */
export const WORLD_W = 1000;
const NORTH = 84;
const SOUTH = -76;

const miller = (lat: number): number => {
  const phi = (Math.max(-80, Math.min(84, lat)) * Math.PI) / 180;
  return 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * phi));
};
const TOP = miller(NORTH);
const SCALE = WORLD_W / (2 * Math.PI);

/** A point's place on the map: x and y in map units. */
export const project = ([lat, lon]: Pin): [number, number] => [
  ((lon + 180) / 360) * WORLD_W,
  (TOP - miller(lat)) * SCALE,
];

/** The world's height in map units. */
export const WORLD_H = (TOP - miller(SOUTH)) * SCALE;

/** A view: x, y, width and height in map units. */
export type View = readonly [x: number, y: number, w: number, h: number];

/** The whole world. */
export const WORLD: View = [0, 0, WORLD_W, WORLD_H];

/**
 * The narrowest view a page's small place map (a place block) shows, in map units: about 150 km,
 * so towns a few kilometres apart stay apart. Shared by albums and the client portal.
 */
export const BLOCK_SPAN = 4;

/**
 * The view that fits a set of pins with room around them, at the map's shape.
 *
 * @param pins The pins to fit.
 * @param aspect The map's width over its height.
 * @param min The narrowest view, in map units, so a single town isn't a street map.
 */
export const fit = (pins: readonly Pin[], aspect = 2, min = 40): View => {
  const pts = pins.map(project);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let w = Math.max((x1 - x0) * 1.5, min);
  let h = Math.max((y1 - y0) * 1.5, min / aspect);
  if (w / h > aspect) h = w / aspect;
  else w = h * aspect;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return [cx - w / 2, cy - h / 2, w, h];
};

/** Douglas–Peucker on an open line, in map units. */
const simplify = (pts: readonly [number, number][], tol: number): [number, number][] => {
  if (pts.length < 3) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop() as [number, number];
    const [ax, ay] = pts[a] as [number, number];
    const [bx, by] = pts[b] as [number, number];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-9;
    let far = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pts[i] as [number, number];
      const d = Math.abs(dy * (x - ax) - dx * (y - ay)) / len;
      if (d > far) [far, at] = [d, i];
    }
    if (far > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
};

/** One country path on a view. */
export interface CountryPath {
  readonly name: string;
  readonly d: string;
  readonly visited: boolean;
}

/**
 * The country outlines for a view, simplified to about half a pixel.
 *
 * @param view What the map shows.
 * @param px The map's width on screen, in pixels.
 * @param visited Pins by the site's country name: a polygon with one inside it is tinted.
 */
export const countryPaths = (
  view: View,
  px: number,
  visited: ReadonlyMap<string, readonly Pin[]>,
): CountryPath[] => {
  const tol = (view[2] / px) * 0.6;
  const digits = view[2] > 300 ? 1 : view[2] > 30 ? 2 : 3;
  const [vx, vy, vw, vh] = view;
  const pad = vw * 0.1;
  const pinsByOutline = new Map<string, Pin[]>();
  for (const [country, pins] of visited) pinsByOutline.set(ALIASES[country] ?? country, [...pins]);
  const inView = (x0: number, x1: number, y0: number, y1: number): boolean =>
    !(x1 < vx - pad || x0 > vx + vw + pad || y1 < vy - pad || y0 > vy + vh + pad);
  return (outlines as unknown as Outline[]).flatMap((c) => {
    const pins = (pinsByOutline.get(c.n) ?? []).map(project);
    const on: string[] = [];
    const off: string[] = [];
    for (const ring of c.p) {
      const pts = ring.map(([lon, lat]) => project([lat, lon]));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (!inView(x0, x1, y0, y1) || Math.max(x1 - x0, y1 - y0) < tol * 1.5) continue;
      // Each half keeps its two ends, so a ring (four points at least) keeps three or more.
      const half = Math.floor(pts.length / 2);
      const line = [
        ...simplify(pts.slice(0, half + 1), tol).slice(0, -1),
        ...simplify(pts.slice(half), tol),
      ];
      const d = `M${line.map(([x, y]) => `${x.toFixed(digits)} ${y.toFixed(digits)}`).join("L")}Z`;
      // Only the rings with a pin are tinted, so a visited country's far-off parts stay plain.
      const has = pins.some(([x, y]) => x >= x0 - 2 && x <= x1 + 2 && y >= y0 - 2 && y <= y1 + 2);
      (has ? on : off).push(d);
    }
    const drawn: CountryPath[] = [];
    if (off.length > 0) drawn.push({ name: c.n, d: off.join(""), visited: false });
    if (on.length > 0) drawn.push({ name: c.n, d: on.join(""), visited: true });
    return drawn;
  });
};
