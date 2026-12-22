// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The location history column of the timeline: where the phone was over some span, from the
 * Timeline file, as stays (a while in one place, with its town) and the moves between them.
 *
 * @module
 */

import { firstFrom, meters, type Gazetteer, type TrackPoint } from "../../meta/places.ts";
import type { Track } from "../../meta/timeline.ts";

/** How far the phone may wander and still be in one place. */
export const STAY_METERS = 1000;

/** How long it must stay to be a stay, not a pause on the way. */
export const STAY_MS = 15 * 60_000;

/** The most stays one answer names, so a long span stays quick to draw. */
export const MOST_STAYS = 400;

/** A span in one place, or a move between places. */
export interface Stay {
  readonly from: number;
  readonly to: number;
  readonly lat: number;
  readonly lon: number;
  /** A move between stays rather than a stay. */
  readonly moving?: true;
  /** The nearest town, for a stay. */
  readonly town?: string;
  readonly country?: string;
}

/** What the history column shows: the stays, and the UTC offsets the phone kept. */
export interface History {
  readonly stays: readonly Stay[];
  readonly zones: Track["zones"];
  /** Stays past the most one answer names, left out. */
  readonly left: number;
}

/** The track's points in a span, in time order: found by halves, as a Timeline is long. */
const within = (points: readonly TrackPoint[], from: number, to: number): TrackPoint[] =>
  points.slice(firstFrom(points, from), firstFrom(points, to + 1));

/** The points as stays and moves: a run of points near the first of them, long enough, is a stay. */
export const staysOf = (points: readonly TrackPoint[]): Stay[] => {
  const out: Stay[] = [];
  let i = 0;
  while (i < points.length) {
    const start = points[i] as TrackPoint;
    let j = i;
    while (j + 1 < points.length && meters(start, points[j + 1] as TrackPoint) <= STAY_METERS)
      j += 1;
    const end = points[j] as TrackPoint;
    if (end.at - start.at >= STAY_MS) {
      out.push({ from: start.at, to: end.at, lat: start.lat, lon: start.lon });
      i = j + 1;
      continue;
    }
    const last = out.at(-1);
    if (last?.moving) out[out.length - 1] = { ...last, to: start.at };
    else out.push({ from: start.at, to: start.at, lat: start.lat, lon: start.lon, moving: true });
    i += 1;
  }
  return out;
};

/** The history of a span, each stay named by its nearest town. */
export const historyOf = async (
  track: Track,
  from: number,
  to: number,
  gazetteer: Gazetteer,
): Promise<History> => {
  const all = staysOf(within(track.points, from, to));
  const stays = all.slice(0, MOST_STAYS);
  const named = await Promise.all(
    stays.map(async (s): Promise<Stay> => {
      if (s.moving) return s;
      const town = await gazetteer.nearest(s);
      return Object.assign(
        {},
        s,
        town?.town ? { town: town.town } : {},
        town?.country ? { country: town.country } : {},
      );
    }),
  );
  return {
    stays: named,
    zones: track.zones.filter((z) => z.to >= from && z.from <= to),
    left: all.length - stays.length,
  };
};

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
