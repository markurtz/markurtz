// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map's data: a pin for each picture with a place (the file's, or one collected in Changes),
 * the parts of countries with a pin, which the map tints, and the pins inside a dragged box.
 *
 * @module
 */

import type { Laid } from "../../places/model.ts";

/** A pin: a picture's place, where that place came from, and why. */
export interface Pin {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  /** From the file; suggested by a fill; or changed by hand and not yet written. */
  readonly state: "file" | "suggested" | "changed";
  readonly reason?: string | undefined;
}

/** The pins of the pictures with a place. */
export const pinsOf = (pictures: readonly Laid[]): Pin[] =>
  pictures.flatMap((p): Pin[] => {
    if (p.lat === undefined || p.lon === undefined) return [];
    const pending = p.pending["lat"] ?? p.pending["lon"];
    return [
      {
        id: p.picture.id,
        lat: p.lat,
        lon: p.lon,
        state: pending?.source ?? "file",
        ...(pending?.reason ? { reason: pending.reason } : {}),
      },
    ];
  });

/** Pins as the map's data, the picked ones marked. */
export const pinData = (pins: readonly Pin[], picked: ReadonlySet<string>) => ({
  type: "FeatureCollection" as const,
  features: pins.map((p) => ({
    type: "Feature" as const,
    properties: { id: p.id, picked: picked.has(p.id) },
    geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] },
  })),
});

/** The country outlines as the server gives them. */
export interface Countries {
  readonly type: "FeatureCollection";
  readonly features: readonly {
    readonly type: "Feature";
    readonly properties: { readonly name: string };
    readonly geometry: {
      readonly type: "MultiPolygon";
      readonly coordinates: readonly (readonly (readonly (readonly number[])[])[])[];
    };
  }[];
}

/** Whether a point is inside a ring of [lon, lat] pairs (even-odd). */
export const inRing = (lon: number, lat: number, ring: readonly (readonly number[])[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi = 0, yi = 0] = ring[i] as readonly number[];
    const [xj = 0, yj = 0] = ring[j] as readonly number[];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/**
 * The parts of countries with a pin in them: only those polygons, so a week in Paris doesn't
 * tint French Guiana.
 */
export const visitedOf = (countries: Countries, pins: readonly Pin[]) => ({
  type: "FeatureCollection" as const,
  features: countries.features.flatMap((f) => {
    const parts = f.geometry.coordinates.filter((polygon) => {
      const ring = polygon[0] ?? [];
      const lons = ring.map((p) => p[0] ?? 0);
      const lats = ring.map((p) => p[1] ?? 0);
      const [w, e, s, n] = [
        Math.min(...lons),
        Math.max(...lons),
        Math.min(...lats),
        Math.max(...lats),
      ];
      return pins.some(
        (p) => p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n && inRing(p.lon, p.lat, ring),
      );
    });
    return parts.length
      ? [{ ...f, geometry: { type: "MultiPolygon" as const, coordinates: parts } }]
      : [];
  }),
});

/** A box on the screen, from two corners in any order. */
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The pins inside a box, given where each falls on the screen. */
export const pinsInBox = (
  pins: readonly Pin[],
  box: Box,
  at: (pin: Pin) => { x: number; y: number },
): string[] => {
  const [l, r] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)];
  const [t, b] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
  return pins.flatMap((p) => {
    const { x, y } = at(p);
    return x >= l && x <= r && y >= t && y <= b ? [p.id] : [];
  });
};
