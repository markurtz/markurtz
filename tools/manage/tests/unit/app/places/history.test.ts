// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The location history column: a track's points as stays and moves, each stay named by its
// nearest town, with the offsets the phone kept; and the same span as a path for the map.
import { describe, expect, test } from "vitest";
import {
  historyOf,
  MOST_STAYS,
  pathOf,
  STAY_MS,
  staysOf,
} from "../../../../src/app/places/history.ts";
import type { Gazetteer } from "../../../../src/meta/places.ts";

const MIN = 60_000;
const at = (min: number, lat: number, lon = -68.3) => ({ at: min * MIN, lat, lon });

/** A gazetteer that names every point Ushuaia, but the far south nothing. */
const towns = {
  nearest: (p: { lat: number }) =>
    Promise.resolve(p.lat < -60 ? undefined : { town: "Ushuaia", country: "Argentina" }),
} as unknown as Gazetteer;

describe("the location history", { tags: ["smoke"] }, () => {
  test("stays where the phone kept still a while, moves between", () => {
    const points = [
      at(0, -54.8),
      at(10, -54.8001),
      at(20, -54.8002),
      at(25, -54.9),
      at(26, -55.0),
      at(30, -55.1),
      at(60, -55.1001),
    ];
    expect(staysOf(points)).toEqual([
      { from: 0, to: 20 * MIN, lat: -54.8, lon: -68.3 },
      { from: 25 * MIN, to: 26 * MIN, lat: -54.9, lon: -68.3, moving: true },
      { from: 30 * MIN, to: 60 * MIN, lat: -55.1, lon: -68.3 },
    ]);
    expect(staysOf([])).toEqual([]);
    expect(STAY_MS).toBe(15 * MIN);
  });

  test("names the stays, keeps the span's offsets, and draws no more than it can", async () => {
    const track = {
      points: [at(0, -54.8), at(30, -54.8), at(40, -70), at(80, -70), at(90, -60.5)],
      zones: [
        { from: 0, to: 30 * MIN, minutes: -180 },
        { from: 500 * MIN, to: 600 * MIN, minutes: 0 },
      ],
    };
    const history = await historyOf(track, 0, 100 * MIN, towns);
    expect(history.stays).toEqual([
      { from: 0, to: 30 * MIN, lat: -54.8, lon: -68.3, town: "Ushuaia", country: "Argentina" },
      { from: 40 * MIN, to: 80 * MIN, lat: -70, lon: -68.3 },
      { from: 90 * MIN, to: 90 * MIN, lat: -60.5, lon: -68.3, moving: true },
    ]);
    expect(history.zones).toEqual([{ from: 0, to: 30 * MIN, minutes: -180 }]);
    const many = Array.from({ length: MOST_STAYS + 5 }, (_, i) => [
      at(i * 40, i),
      at(i * 40 + 20, i),
    ]).flat();
    const cut = await historyOf({ points: many, zones: [] }, 0, 1e12, towns);
    expect(cut.stays).toHaveLength(MOST_STAYS);
    expect(cut.left).toBe(5);
    expect(history.left).toBe(0);
  });

  test("a span as a path: every point when few, evenly spaced ones end to end when many", () => {
    const track = {
      points: [at(0, -54.8), at(10, -54.9), at(20, -55), at(30, -55.1), at(40, -55.2)],
      zones: [{ from: 0, to: 15 * MIN, minutes: -180 }],
    };
    expect(pathOf(track, 10 * MIN, 30 * MIN)).toEqual({
      points: [
        [10 * MIN, -54.9, -68.3],
        [20 * MIN, -55, -68.3],
        [30 * MIN, -55.1, -68.3],
      ],
      zones: [{ from: 0, to: 15 * MIN, minutes: -180 }],
      skipped: 0,
    });
    const cut = pathOf(track, 0, 40 * MIN, 2);
    expect(cut.points.map(([ms]) => ms / MIN)).toEqual([0, 30, 40]);
    expect(cut.skipped).toBe(2);
    expect(pathOf(track, 50 * MIN, 60 * MIN)).toEqual({ points: [], zones: [], skipped: 0 });
  });
});
