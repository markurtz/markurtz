// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The map's data: a pin for each picture with a place (the file's, or one waiting in the unsaved
 * edits), the parts of countries with a pin, which the map tints, and the pins inside a dragged
 * box.
 *
 * @module
 */

import type { Laid } from "../../places/model.ts";
import { imageName, type PinKind } from "../../../site/panel/map/images.ts";

/** A pin: a picture's place, how it is known, and for an estimate, the edit and why. */
export interface Pin {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  /**
   * Known (from the file), estimated (a suggestion not yet accepted), or moved (an edit by hand,
   * or an accepted suggestion, not yet saved).
   */
  readonly kind: PinKind;
  /** The unsaved edit or suggestion that sets the place. */
  readonly change?: string | undefined;
  readonly reason?: string | undefined;
}

/**
 * The pins of the pictures with a place.
 *
 * @param accepted - Whether a suggestion was accepted: then it is a move, not an estimate.
 */
export const pinsOf = (
  pictures: readonly Laid[],
  accepted: (change: string) => boolean = () => false,
): Pin[] =>
  pictures.flatMap((p): Pin[] => {
    if (p.lat === undefined || p.lon === undefined) return [];
    const pending = p.pending["lat"] ?? p.pending["lon"];
    const kind: PinKind = !pending
      ? "known"
      : pending.source === "suggested" && !accepted(pending.change)
        ? "estimated"
        : "moved";
    return [
      {
        id: p.picture.id,
        lat: p.lat,
        lon: p.lon,
        kind,
        ...(pending ? { change: pending.change } : {}),
        ...(pending?.reason ? { reason: pending.reason } : {}),
      },
    ];
  });

/** Where a pin is, as a key: pins at the same spot share it. */
export const spotOf = (p: { readonly lat: number; readonly lon: number }): string =>
  `${p.lat},${p.lon}`;

/** The pins at each spot, so pins stacked on one spot can say how many they are. */
export const stacksOf = (pins: readonly Pin[]): Map<string, Pin[]> => {
  const stacks = new Map<string, Pin[]>();
  for (const p of pins) {
    const key = spotOf(p);
    stacks.set(key, [...(stacks.get(key) ?? []), p]);
  }
  return stacks;
};

/**
 * Pins as the map's data, each with its image (the picked ones marked) and how many pins share
 * its spot (`here`), counted among these pins.
 */
export const pinData = (pins: readonly Pin[], picked: ReadonlySet<string>) => {
  const stacks = stacksOf(pins);
  return {
    type: "FeatureCollection" as const,
    features: pins.map((p) => ({
      type: "Feature" as const,
      properties: {
        id: p.id,
        kind: p.kind,
        image: imageName(p.kind, picked.has(p.id)),
        here: stacks.get(spotOf(p))?.length ?? 1,
      },
      geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] },
    })),
  };
};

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
