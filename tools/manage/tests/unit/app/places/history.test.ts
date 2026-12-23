// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The location history over a span as a path for the map, with the offsets the phone kept.
import { describe, expect, test } from "vitest";
import { pathOf } from "../../../../src/app/places/history.ts";

const MIN = 60_000;
const at = (min: number, lat: number, lon = -68.3) => ({ at: min * MIN, lat, lon });

describe("the location history", { tags: ["smoke"] }, () => {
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
