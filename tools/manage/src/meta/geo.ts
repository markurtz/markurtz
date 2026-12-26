// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Sums on points that the panel shares with the fixer, kept apart from the fixer's geolocation
 * database (which reads and writes files) so the browser can take them: distances, and which of
 * the site's country outlines a point is in (so a point in Antarctica, a thousand km from any
 * town, still reads "Antarctica").
 *
 * @module
 */

/** The distance between two points, in meters. */
export const meters = (
  a: { readonly lat: number; readonly lon: number },
  b: { readonly lat: number; readonly lon: number },
): number => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** A country as the site keeps its outline: its name and its polygons' outer rings, [lon, lat]. */
export interface Outline {
  readonly n: string;
  readonly p: readonly (readonly (readonly [number, number])[])[];
}

/** Whether a point is inside a ring, by counting the edges a line east of it crosses. */
export const inRing = (lat: number, lon: number, ring: readonly (readonly [number, number])[]) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as readonly [number, number];
    const [xj, yj] = ring[j] as readonly [number, number];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/** The ring's box: its middle, and how big it is. */
const boxOf = (ring: readonly (readonly [number, number])[]) => {
  // A ring with no points is no place and has no size.
  if (!ring.length) return { lat: 0, lon: 0, size: 0 };
  let [w, s, e, n] = [180, 90, -180, -90];
  for (const [lon, lat] of ring) {
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  return { lat: (s + n) / 2, lon: (w + e) / 2, size: (e - w) * (n - s) };
};

/**
 * The outline a point is in, by name; none at sea or past every outline. The outlines keep no
 * holes, so a country inside another (Lesotho in South Africa) is in both: the smallest ring
 * the point is in names it.
 */
export const regionAt = (
  outlines: readonly Outline[],
  p: { readonly lat: number; readonly lon: number },
): string | undefined => {
  let best: { readonly n: string; readonly size: number } | undefined;
  for (const o of outlines)
    for (const ring of o.p) {
      if (!inRing(p.lat, p.lon, ring)) continue;
      const { size } = boxOf(ring);
      if (!best || size < best.size) best = { n: o.n, size };
    }
  return best?.n;
};

/** Each outline as a place to pick: put at the middle of its biggest ring. */
export const regionsOf = (
  outlines: readonly Outline[],
): { name: string; lat: number; lon: number }[] =>
  outlines.flatMap((o) => {
    const biggest = o.p
      .map(boxOf)
      .toSorted((a, b) => b.size - a.size)
      .at(0);
    if (!biggest?.size) return [];
    return [
      {
        name: o.n,
        lat: Math.round(biggest.lat * 1e4) / 1e4,
        lon: Math.round(biggest.lon * 1e4) / 1e4,
      },
    ];
  });
