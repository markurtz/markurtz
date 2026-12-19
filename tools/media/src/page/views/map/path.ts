// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The location history on the map: which dates it covers (those of the selected pictures, else of
 * the filtered ones, else of the whole album, or dates set by hand), the path as map data, where
 * the path was at a time, and so where each picture taken along it sits by its capture time.
 *
 * @module
 */

import type { Laid } from "../../places/model.ts";
import { momentOf } from "../../time/model.ts";

/** Whose dates the location history follows. */
export type DatesOf = "selection" | "filtered" | "album" | "custom";

/** Each, in words, as the dates control names it. */
export const DATES_WORDS: Readonly<Record<DatesOf, string>> = {
  selection: "Selection",
  filtered: "Filtered pictures",
  album: "Album",
  custom: "Custom dates",
};

/** A span of days, as `YYYY-MM-DD` dates, the first and last of it. */
export interface Days {
  readonly from: string;
  readonly to: string;
}

/** The longest a phone's day can reach past UTC, either way: a day's span is widened by it. */
export const DAY_REACH_MS = 14 * 3_600_000;

/** The pictures' days: the first and last of their capture dates, as their clocks read them. */
export const daysOf = (pictures: readonly Laid[]): Days | undefined => {
  const dates = pictures.flatMap((p) => (p.taken ? [p.taken.slice(0, 10)] : [])).toSorted();
  const from = dates[0];
  const to = dates.at(-1);
  return from && to ? { from, to } : undefined;
};

/**
 * The instants a span of days covers: from the first day's start to the last day's end, widened
 * by the most any clock can be from UTC, so no zone's day is cut short.
 */
export const spanOf = (days: Days): { from: number; to: number } | undefined => {
  const from = Date.parse(`${days.from}T00:00:00Z`);
  const to = Date.parse(`${days.to}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return undefined;
  return { from: from - DAY_REACH_MS, to: to + 86_400_000 + DAY_REACH_MS };
};

/** A date as `Jan 10`, with its year when asked. */
const dayText = (date: string, year: boolean): string =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

/** A span of days in words: `Jan 10, 2025`, `Jan 10 to Jan 13, 2025`, or across years. */
export const daysText = (days: Days): string => {
  if (days.from === days.to) return dayText(days.from, true);
  const sameYear = days.from.slice(0, 4) === days.to.slice(0, 4);
  return `${dayText(days.from, !sameYear)} to ${dayText(days.to, true)}`;
};

/** A point of the path, as the server sends it: [ms, lat, lon]. */
export type PathPoint = readonly [number, number, number];

/** The longest gap between two points of the path that a picture's time may fall in. */
export const PATH_GAP_MS = 2 * 3_600_000;

/** Where the path was at an instant: between the two points around it, if they are close. */
export const pathAt = (
  points: readonly PathPoint[],
  at: number,
): { lat: number; lon: number } | undefined => {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((points[mid] as PathPoint)[0] < at) lo = mid + 1;
    else hi = mid;
  }
  const b = points[lo];
  const a = points[lo - 1];
  if (b && b[0] === at) return { lat: b[1], lon: b[2] };
  if (!a || !b || b[0] - a[0] > PATH_GAP_MS) return undefined;
  const f = (at - a[0]) / (b[0] - a[0]);
  return { lat: a[1] + (b[1] - a[1]) * f, lon: a[2] + (b[2] - a[2]) * f };
};

/** The path as a line through its points, and its points, as map data. */
export const pathData = (points: readonly PathPoint[]) => ({
  line: {
    type: "FeatureCollection" as const,
    features:
      points.length > 1
        ? [
            {
              type: "Feature" as const,
              properties: {},
              geometry: {
                type: "LineString" as const,
                coordinates: points.map(([, lat, lon]) => [lon, lat]),
              },
            },
          ]
        : [],
  },
  points: {
    type: "FeatureCollection" as const,
    features: points.map(([at, lat, lon]) => ({
      type: "Feature" as const,
      properties: { at },
      geometry: { type: "Point" as const, coordinates: [lon, lat] },
    })),
  },
});

/**
 * The pictures taken along the path, each where the path was at its capture time: a picture far
 * from its own pin there has a wrong time or zone.
 */
export const onPathData = (pictures: readonly Laid[], points: readonly PathPoint[]) => ({
  type: "FeatureCollection" as const,
  features: pictures.flatMap((p) => {
    const at = momentOf(p);
    const there = at === undefined ? undefined : pathAt(points, at);
    return there
      ? [
          {
            type: "Feature" as const,
            properties: { id: p.picture.id },
            geometry: { type: "Point" as const, coordinates: [there.lon, there.lat] },
          },
        ]
      : [];
  }),
});

/** The UTC offset kept at an instant, in minutes, from the spans the path came with. */
export const offsetAt = (
  zones: readonly { readonly from: number; readonly to: number; readonly minutes: number }[],
  at: number,
): number | undefined => zones.find((z) => z.from <= at && at <= z.to)?.minutes;

/** An instant of the path in words, on the phone's clock when its offset is known, else in UTC. */
export const pathTimeText = (at: number, minutes: number | undefined): string => {
  const d = new Date(at + (minutes ?? 0) * 60_000);
  const day = d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const time = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
  if (minutes === undefined) return `${day}, ${time} UTC`;
  const sign = minutes < 0 ? "−" : "+";
  const a = Math.abs(minutes);
  const zone = `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, "0")}` : ""}`;
  return `${day}, ${time} ${minutes === 0 ? "UTC" : zone}`;
};
