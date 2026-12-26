// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The rows of Time and place: time going down, one row an hour that has a picture in it, read in
 * one zone (the page's commonest), with each camera's pictures of that hour in its column and
 * where the location history puts you then.
 *
 * @module
 */

import { instant, localAt } from "../../../meta/times.ts";
import { type Stream, momentOf } from "./clocks.ts";
import type { Spot } from "./model.ts";

/** One hour's row. */
export interface Row {
  /** The hour, `YYYY-MM-DD HH`, in the rows' zone. */
  readonly key: string;
  readonly day: string;
  readonly hour: string;
  /** The hour's start, in ms. */
  readonly from: number;
  /** Each camera's pictures in the hour, by its stream's key, in time order. */
  readonly cells: ReadonlyMap<string, readonly Spot[]>;
  /** Whether it is the first row of its day. */
  readonly firstOfDay: boolean;
}

/** An hour, in ms. */
const HOUR = 3_600_000;

/** The zone the rows read in: the commonest of the pictures', else UTC. */
export const rowsZone = (streams: readonly Stream[]): string => {
  const n = new Map<string, number>();
  for (const s of streams)
    for (const p of s.spots) if (p.zone) n.set(p.zone, (n.get(p.zone) ?? 0) + 1);
  return [...n].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? "+00:00";
};

/** The rows for some streams, read in a zone; and the pictures with no time, which have none. */
export const rowsOf = (
  streams: readonly Stream[],
  zone: string,
): { rows: Row[]; untimed: Spot[] } => {
  const by = new Map<string, { from: number; cells: Map<string, Spot[]> }>();
  const untimed: Spot[] = [];
  for (const stream of streams)
    for (const s of stream.spots) {
      // A camera that kept no zone is read as set to the one its stream keeps, else the rows'.
      const at = momentOf(s, stream.zone ?? zone);
      if (at === undefined) {
        untimed.push(s);
        continue;
      }
      const key = localAt(at, zone, false).slice(0, 13);
      // The hour starts where the rows' zone starts it: half an hour off UTC's in +05:30.
      const row = by.get(key) ?? { from: instant(`${key}:00:00`, zone), cells: new Map() };
      row.cells.set(stream.key, [...(row.cells.get(stream.key) ?? []), s]);
      by.set(key, row);
    }
  let day = "";
  const rows = [...by]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([key, r]): Row => {
      const d = key.slice(0, 10);
      const firstOfDay = d !== day;
      day = d;
      return { key, day: d, hour: key.slice(11, 13), from: r.from, cells: r.cells, firstOfDay };
    });
  return { rows, untimed };
};

/** A day as a row's head says it: `Tue, Dec 24`, with `, 2024` when the rows span years. */
export const dayText = (day: string, year = false): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(year ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  });

/** Where the location history puts you in an hour: the point nearest its middle, within it. */
export const pointIn = (
  path: readonly (readonly [number, number, number])[],
  from: number,
): { lat: number; lon: number } | undefined => {
  const mid = from + HOUR / 2;
  let best: readonly [number, number, number] | undefined;
  for (const p of path) {
    if (p[0] < from || p[0] >= from + HOUR) continue;
    if (!best || Math.abs(p[0] - mid) < Math.abs(best[0] - mid)) best = p;
  }
  return best ? { lat: best[1], lon: best[2] } : undefined;
};
