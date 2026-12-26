// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Pictures as pins on the map: each drawn as the image for how its place is known, the picked
 * ones marked, and pins stacked on one spot saying how many they are.
 *
 * @module
 */

import { meters } from "../../../meta/geo.ts";
import { imageName, type PinKind } from "./images.ts";

/** A pin: a picture's place, and how it is known. */
export interface Pin {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  /** Known (from the file), or moved (an edit waiting to be saved). */
  readonly kind: PinKind;
}

/** Where a pin is, as a key: pins at the same spot share it. */
const keyOf = (p: Pin): string => `${p.lat},${p.lon}`;

/**
 * Pins as the map's data, each with its image and how many pins share its spot (`here`). The
 * count is over `all` the map's pins, so a stack split between two sources (picked and not)
 * says the same whole number on both.
 */
export const pinData = (
  pins: readonly Pin[],
  picked: ReadonlySet<string>,
  all: readonly Pin[] = pins,
) => {
  const here = new Map<string, number>();
  for (const p of all) here.set(keyOf(p), (here.get(keyOf(p)) ?? 0) + 1);
  return {
    type: "FeatureCollection" as const,
    features: pins.map((p) => ({
      type: "Feature" as const,
      properties: {
        id: p.id,
        image: imageName(p.kind, picked.has(p.id)),
        here: here.get(keyOf(p)) as number,
      },
      geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] },
    })),
  };
};

/** A path of [ms, lat, lon] points as a line, broken where it leaves a gap of hours. */
export const lineData = (points: readonly (readonly [number, number, number])[]) => {
  const GAP_MS = 2 * 3_600_000;
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  let last: number | undefined;
  for (const [at, lat, lon] of points) {
    if (last !== undefined && at - last > GAP_MS && run.length) {
      runs.push(run);
      run = [];
    }
    run.push([lon, lat]);
    last = at;
  }
  if (run.length) runs.push(run);
  return {
    type: "FeatureCollection" as const,
    features: runs.map((coordinates) => ({
      type: "Feature" as const,
      properties: {},
      geometry: { type: "LineString" as const, coordinates },
    })),
  };
};

/** How far from the middle of the pins a pin is still in the main group, in km. */
export const MAIN_KM = 500;

/** The middle of some numbers: the one halfway when sorted. */
const middle = (ns: readonly number[]): number => {
  const sorted = ns.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};

/**
 * The main group of pins, which the map fits, and those far from it, listed apart: a stray
 * picture in Paris doesn't shrink a trip to Antarctica to a dot. With no group holding most of
 * the pins, they are all the main group.
 */
export const mainOf = (pins: readonly Pin[]): { main: Pin[]; far: Pin[] } => {
  if (pins.length < 3) return { main: [...pins], far: [] };
  const lat = middle(pins.map((p) => p.lat));
  const lon = middle(pins.map((p) => p.lon));
  const main = pins.filter((p) => meters(p, { lat, lon }) <= MAIN_KM * 1000);
  if (main.length * 2 < pins.length) return { main: [...pins], far: [] };
  return { main, far: pins.filter((p) => !main.includes(p)) };
};
