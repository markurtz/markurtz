// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map's drawing, apart from its outlines: Miller's projection, a view that fits some pins, and
 * country paths simplified for a view from outlines given to it. src/lib/map.ts gives it the
 * site's outlines at build; the client portal fetches them only when its map opens.
 *
 * @module
 */

import type { Pin } from "./places";

/** One country's outline: its name and its polygons' outer rings, as [lon, lat] pairs. */
export interface Outline {
  readonly n: string;
  readonly p: readonly (readonly (readonly [number, number])[])[];
}

/** The site's names for countries Natural Earth names otherwise. */
const ALIASES: Record<string, string> = {
  "United States": "United States of America",
};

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
 * so towns a few kilometers apart stay apart. Shared by albums and the client portal.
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
  // No pins to fit: the whole world, where the least and most of nothing gave no numbers at all.
  if (pins.length === 0) return [0, 0, WORLD_W, WORLD_H];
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

/** A ring as an SVG path, simplified to `tol` map units. */
const ringPath = (pts: readonly [number, number][], tol: number, digits: number): string => {
  // Each half keeps its two ends, so a ring (four points at least) keeps three or more.
  const half = Math.floor(pts.length / 2);
  const line = [
    ...simplify(pts.slice(0, half + 1), tol).slice(0, -1),
    ...simplify(pts.slice(half), tol),
  ];
  return `M${line.map(([x, y]) => `${x.toFixed(digits)} ${y.toFixed(digits)}`).join("L")}Z`;
};

/** How many decimals a view's paths keep: more the closer it is. */
const digitsFor = (view: View): number => (view[2] > 300 ? 1 : view[2] > 30 ? 2 : 3);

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
 * @param outlines The countries' outlines.
 */
export const countryPaths = (
  view: View,
  px: number,
  visited: ReadonlyMap<string, readonly Pin[]>,
  outlines: readonly Outline[],
): CountryPath[] => {
  const tol = (view[2] / px) * 0.6;
  const digits = digitsFor(view);
  const [vx, vy, vw, vh] = view;
  const pad = vw * 0.1;
  const pinsByOutline = new Map<string, Pin[]>();
  for (const [country, pins] of visited) pinsByOutline.set(ALIASES[country] ?? country, [...pins]);
  const inView = (x0: number, x1: number, y0: number, y1: number): boolean =>
    !(x1 < vx - pad || x0 > vx + vw + pad || y1 < vy - pad || y0 > vy + vh + pad);
  return outlines.flatMap((c) => {
    const pins = (pinsByOutline.get(c.n) ?? []).map(project);
    const on: string[] = [];
    const off: string[] = [];
    for (const ring of c.p) {
      const pts = ring.map(([lon, lat]) => project([lat, lon]));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (!inView(x0, x1, y0, y1) || Math.max(x1 - x0, y1 - y0) < tol * 1.5) continue;
      const d = ringPath(pts, tol, digits);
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

/**
 * One state, province or other first-level region: its name and its polygons' outer rings, each a
 * flat list of longitudes and latitudes (lon, lat, lon, lat, ...), so the file stays small.
 */
export interface RegionOutline {
  readonly n: string;
  readonly p: readonly (readonly number[])[];
}

/** A place on the map with how many photos were taken there. */
export interface Spot {
  readonly pin: Pin;
  readonly photos: number;
}

/** One region with photos in it, drawn for a view, and how deep its shade is (1 to 3). */
export interface RegionPath {
  readonly name: string;
  readonly d: string;
  readonly photos: number;
  readonly level: 1 | 2 | 3;
}

/** Whether a point (lon, lat) is inside a flat ring, by the even-odd rule. */
const inside = (lon: number, lat: number, ring: readonly number[]): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i] as number;
    const yi = ring[i + 1] as number;
    const xj = ring[j] as number;
    const yj = ring[j + 1] as number;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

/** How far a point is from a ring's nearest corner, in degrees. */
const near = (lon: number, lat: number, ring: readonly number[]): number => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i += 2)
    best = Math.min(best, Math.hypot((ring[i] as number) - lon, (ring[i + 1] as number) - lat));
  return best;
};

/** A town on the coast can sit just off a region's simplified edge: this far still counts. */
const SHORE = 0.4;

/** A flat ring's box, in degrees: its least and most longitude and latitude. */
type Box = readonly [lon0: number, lon1: number, lat0: number, lat1: number];

/** Each ring's box, worked out once: the outlines are read once and asked about for every place. */
const BOXES = new WeakMap<readonly number[], Box>();

const boxOf = (ring: readonly number[]): Box => {
  let box = BOXES.get(ring);
  if (!box) {
    let [lon0, lon1, lat0, lat1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      const lon = ring[i] as number;
      const lat = ring[i + 1] as number;
      if (lon < lon0) lon0 = lon;
      if (lon > lon1) lon1 = lon;
      if (lat < lat0) lat0 = lat;
      if (lat > lat1) lat1 = lat;
    }
    box = [lon0, lon1, lat0, lat1];
    BOXES.set(ring, box);
  }
  return box;
};

/** Whether a point is within `pad` degrees of a ring's box: only then can the ring hold it or come that near. */
const inBox = (lon: number, lat: number, ring: readonly number[], pad = 0): boolean => {
  const [lon0, lon1, lat0, lat1] = boxOf(ring);
  return lon >= lon0 - pad && lon <= lon1 + pad && lat >= lat0 - pad && lat <= lat1 + pad;
};

/**
 * The regions that hold some places, each shaded by how many photos were taken in it: the more
 * photos, the deeper, on a log scale so one big trip doesn't wash the rest out. A place in no region
 * the outlines know (the open sea, or a region too small to keep) shades none: its country's tint
 * still shows it.
 *
 * @param view What the map shows.
 * @param px The map's width on screen, in pixels.
 * @param spots The places, each with its number of photos.
 * @param outlines The regions' outlines.
 */
export const regionPaths = (
  view: View,
  px: number,
  spots: readonly Spot[],
  outlines: readonly RegionOutline[],
): RegionPath[] => {
  const photos = new Map<RegionOutline, number>();
  for (const { pin, photos: n } of spots) {
    const [lat, lon] = pin;
    let found = outlines.find((r) =>
      r.p.some((ring) => inBox(lon, lat, ring) && inside(lon, lat, ring)),
    );
    if (!found) {
      let best = SHORE;
      for (const r of outlines)
        for (const ring of r.p) {
          if (!inBox(lon, lat, ring, best)) continue;
          const d = near(lon, lat, ring);
          if (d < best) [best, found] = [d, r];
        }
    }
    if (found) photos.set(found, (photos.get(found) ?? 0) + n);
  }
  const most = Math.max(1, ...photos.values());
  const tol = (view[2] / px) * 0.6;
  const digits = digitsFor(view);
  const [vx, vy, vw, vh] = view;
  const pad = vw * 0.1;
  return [...photos].flatMap(([r, n]) => {
    const d = r.p
      .map((ring) => {
        // A ring off the map, or too small to see at this size, is not drawn (as for countries).
        const [lon0, lon1, lat0, lat1] = boxOf(ring);
        const [x0, y1] = project([lat0, lon0]);
        const [x1, y0] = project([lat1, lon1]);
        if (x1 < vx - pad || x0 > vx + vw + pad || y1 < vy - pad || y0 > vy + vh + pad) return "";
        if (Math.max(x1 - x0, y1 - y0) < tol * 1.5) return "";
        const pts: [number, number][] = [];
        for (let i = 0; i < ring.length; i += 2)
          pts.push(project([ring[i + 1] as number, ring[i] as number]));
        return ringPath(pts, tol, digits);
      })
      .join("");
    const share = most > 1 ? Math.log(Math.max(n, 1)) / Math.log(most) : 1;
    const level = share > 2 / 3 ? 3 : share > 1 / 3 ? 2 : 1;
    // A region with nothing left to draw in this view is left out.
    return d ? [{ name: r.n, d, photos: n, level } as const] : [];
  });
};
