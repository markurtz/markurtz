// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The location history on the map: the days it covers and their words, the instants those days
// reach, where the path was at a time, and the path and the pictures on it as map data.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/page/api.ts";
import { layOver } from "../../../../../src/page/places/model.ts";
import {
  DAY_REACH_MS,
  daysOf,
  daysText,
  offsetAt,
  onPathData,
  PATH_GAP_MS,
  pathAt,
  pathData,
  type PathPoint,
  pathTimeText,
  spanOf,
} from "../../../../../src/page/views/map/path.ts";
import { shot } from "../../../../helpers/places.ts";

const H = 3_600_000;
const T0 = Date.UTC(2024, 11, 24, 12);

describe("the location history on the map", { tags: ["smoke"] }, () => {
  test("the days of the pictures, in words, and the instants they reach", () => {
    const laid = layOver(
      [
        shot("b.jpg", "2024-12-26 08:00:00"),
        shot("a.jpg", "2024-12-24 10:00:00"),
        shot("n.jpg", undefined),
      ],
      [],
    );
    const days = daysOf(laid);
    expect(days).toEqual({ from: "2024-12-24", to: "2024-12-26" });
    expect(daysOf(laid.slice(2))).toBeUndefined();
    expect(daysText(days as NonNullable<typeof days>)).toBe("Dec 24 to Dec 26, 2024");
    expect(daysText({ from: "2024-12-24", to: "2024-12-24" })).toBe("Dec 24, 2024");
    expect(daysText({ from: "2024-12-30", to: "2025-01-02" })).toBe("Dec 30, 2024 to Jan 2, 2025");
    expect(spanOf({ from: "2024-12-24", to: "2024-12-24" })).toEqual({
      from: Date.UTC(2024, 11, 24) - DAY_REACH_MS,
      to: Date.UTC(2024, 11, 25) + DAY_REACH_MS,
    });
    expect(spanOf({ from: "2024-12-25", to: "2024-12-24" })).toBeUndefined();
    expect(spanOf({ from: "later", to: "2024-12-24" })).toBeUndefined();
  });

  test("where the path was at a time, if its points around it are close", () => {
    const points: PathPoint[] = [
      [T0, -54, -68],
      [T0 + H, -55, -69],
      [T0 + H + PATH_GAP_MS + 1, -60, -70],
    ];
    expect(pathAt(points, T0 + H / 2)).toEqual({ lat: -54.5, lon: -68.5 });
    expect(pathAt(points, T0 + H)).toEqual({ lat: -55, lon: -69 });
    expect(pathAt(points, T0 + 2 * H)).toBeUndefined();
    expect(pathAt(points, T0 - 1)).toBeUndefined();
    expect(pathAt(points, T0 + 10 * PATH_GAP_MS)).toBeUndefined();
    expect(pathAt([], T0)).toBeUndefined();
  });

  test("the path as a line and its points; the pictures where the path was then", () => {
    const points: PathPoint[] = [
      [T0, -54, -68],
      [T0 + H, -55, -69],
    ];
    const drawn = pathData(points);
    expect(drawn.line.features[0]?.geometry.coordinates).toEqual([
      [-68, -54],
      [-69, -55],
    ]);
    expect(drawn.points.features.map((f) => f.properties.at)).toEqual([T0, T0 + H]);
    expect(pathData(points.slice(0, 1)).line.features).toEqual([]);
    // 09:30 at -03:00 is 12:30 UTC, half way along; one with no time, or off the path, is left out.
    const on = shot("a.jpg", "2024-12-24 09:30:00", { zone: "-03:00" });
    const off = shot("b.jpg", "2024-12-20 09:30:00", { zone: "-03:00" });
    const none = shot("n.jpg", undefined);
    expect(onPathData(layOver([on, off, none] as Picture[], []), points).features).toEqual([
      {
        type: "Feature",
        properties: { id: on.id },
        geometry: { type: "Point", coordinates: [-68.5, -54.5] },
      },
    ]);
  });

  test("a time of the path on the phone's clock, else in UTC", () => {
    const zones = [{ from: T0, to: T0 + H, minutes: -180 }];
    expect(offsetAt(zones, T0 + 1)).toBe(-180);
    expect(offsetAt(zones, T0 + 2 * H)).toBeUndefined();
    expect(pathTimeText(T0, -180)).toBe("Tue, Dec 24, 2024, 9:00 AM UTC−03:00");
    expect(pathTimeText(T0, 330)).toBe("Tue, Dec 24, 2024, 5:30 PM UTC+05:30");
    expect(pathTimeText(T0, 0)).toBe("Tue, Dec 24, 2024, 12:00 PM UTC");
    expect(pathTimeText(T0, undefined)).toBe("Tue, Dec 24, 2024, 12:00 PM UTC");
  });
});
