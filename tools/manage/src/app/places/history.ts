// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The location history: where the phone was over some span, from the Timeline file, as a path for
 * the map.
 *
 * @module
 */

import { firstFrom, type TrackPoint } from "../../meta/places.ts";
import type { Track } from "../../meta/timeline.ts";

/** The track's points in a span, in time order: found by halves, as a Timeline is long. */
const within = (points: readonly TrackPoint[], from: number, to: number): TrackPoint[] =>
  points.slice(firstFrom(points, from), firstFrom(points, to + 1));

/** The most points one path answer draws, so a long span stays quick to send and draw. */
export const MOST_PATH_POINTS = 4000;

/** The location history as a path for the map: its points in time order, and the offsets kept. */
export interface Path {
  /** Each point as [ms, lat, lon]. */
  readonly points: readonly (readonly [number, number, number])[];
  readonly zones: Track["zones"];
  /** How many points of the span were passed over to keep the path short. */
  readonly skipped: number;
}

/**
 * The track over a span as a path: every point when they are few, else evenly spaced ones with
 * the first and last kept, so the line still runs end to end.
 */
export const pathOf = (track: Track, from: number, to: number, most = MOST_PATH_POINTS): Path => {
  const all = within(track.points, from, to);
  const step = Math.max(1, Math.ceil(all.length / most));
  const kept = all.filter((_, i) => i % step === 0 || i === all.length - 1);
  return {
    points: kept.map((p) => [p.at, p.lat, p.lon] as const),
    zones: track.zones.filter((z) => z.to >= from && z.from <= to),
    skipped: all.length - kept.length,
  };
};
