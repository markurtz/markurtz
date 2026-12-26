// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Tracks from where a phone has been: a GPX file, or a Google Maps Timeline export in any of its
 * three shapes, read on this machine only and never copied anywhere:
 *
 * - the on-device Timeline.json (Android, and iOS since 2024): `semanticSegments` with their
 *   paths, visits and activities, each with its UTC offset, and `rawSignals` positions;
 * - Takeout's older Records.json: `locations` with E7 coordinates;
 * - the iOS app's export: a list of segments whose points are `geo:` URIs, timed by minutes from
 *   the segment's start.
 *
 * A Timeline segment also says the phone's UTC offset while it lasted, which gives a photo taken
 * then its zone.
 *
 * @module
 */

import { parseGpx, type Point, type TrackPoint } from "./places.ts";

/** A span of time and the UTC offset the phone kept through it, in minutes east of UTC. */
export interface ZoneSpan {
  readonly from: number;
  readonly to: number;
  readonly minutes: number;
}

/** Where a phone was, and the offsets it kept. */
export interface Track {
  readonly points: readonly TrackPoint[];
  readonly zones: readonly ZoneSpan[];
}

/** A Timeline coordinate: `52.37°, 4.89°`, `geo:52.37,4.89`, or `52.37,4.89`. */
export const parseLatLng = (text: unknown): Point | undefined => {
  if (typeof text !== "string") return undefined;
  const m = /^(?:geo:)?\s*(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)°?\s*$/.exec(text.trim());
  return m ? { lat: Number(m[1]), lon: Number(m[2]) } : undefined;
};

/** An instant from a Timeline time, in ms; nothing for a missing or unreadable one. */
const msOf = (text: unknown): number | undefined => {
  const at = typeof text === "string" ? Date.parse(text) : Number.NaN;
  return Number.isNaN(at) ? undefined : at;
};

/** An object's field, if the value is an object. */
const field = (value: unknown, key: string): unknown =>
  value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;

/** A list, or nothing. */
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** A point at a time, if both are known. */
const at = (where: Point | undefined, when: number | undefined): TrackPoint[] =>
  where && when !== undefined ? [{ ...where, at: when }] : [];

/** A field's number, or NaN: a missing, null or empty field is no number, never zero. */
const num = (v: unknown): number =>
  typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;

/** The UTC offset a segment kept, from its start's field, else from its start time's text. */
const offsetOf = (segment: unknown): number | undefined => {
  const minutes = field(segment, "startTimeTimezoneUtcOffsetMinutes");
  if (typeof minutes === "number") return minutes;
  const text = String(field(segment, "startTime") ?? "");
  // A time in UTC ends in Z: no minutes east or west.
  if (text.endsWith("Z")) return 0;
  const m = /([+-])(\d{2}):(\d{2})$/.exec(text);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : undefined;
};

/** One segment's points: its path's, its visit's place at both ends, its activity's ends. */
const segmentPoints = (segment: unknown): TrackPoint[] => {
  const start = msOf(field(segment, "startTime"));
  const end = msOf(field(segment, "endTime"));
  const visit = field(field(segment, "visit"), "topCandidate");
  const place = field(visit, "placeLocation");
  const visited = parseLatLng(field(place, "latLng") ?? place);
  const activity = field(segment, "activity");
  const ends = (key: string): Point | undefined => {
    const v = field(activity, key);
    return parseLatLng(field(v, "latLng") ?? v);
  };
  const path = list(field(segment, "timelinePath")).flatMap((p) => {
    const offset = num(field(p, "durationMinutesOffsetFromStartTime"));
    const time =
      msOf(field(p, "time")) ??
      (start !== undefined && !Number.isNaN(offset) ? start + offset * 60_000 : undefined);
    return at(parseLatLng(field(p, "point")), time);
  });
  // A visit's two ends span its whole time; nothing else does across a gap.
  const stay = (points: TrackPoint[]): TrackPoint[] =>
    start === undefined ? points : points.map((p) => ({ ...p, stay: start }));
  return [
    ...stay(at(visited, start)),
    ...stay(at(visited, end)),
    ...at(ends("start"), start),
    ...at(ends("end"), end),
    ...path,
  ];
};

/** The zone spans of a Timeline's segments. */
const zonesOf = (segments: readonly unknown[]): ZoneSpan[] =>
  segments.flatMap((s) => {
    const from = msOf(field(s, "startTime"));
    const to = msOf(field(s, "endTime"));
    const minutes = offsetOf(s);
    return from !== undefined && to !== undefined && minutes !== undefined
      ? [{ from, to, minutes }]
      : [];
  });

/** Records.json's points. */
const recordPoints = (locations: readonly unknown[]): TrackPoint[] =>
  locations.flatMap((l) => {
    const lat = num(field(l, "latitudeE7"));
    const lon = num(field(l, "longitudeE7"));
    const time = msOf(field(l, "timestamp")) ?? (num(field(l, "timestampMs")) || undefined);
    return Number.isNaN(lat) || Number.isNaN(lon)
      ? []
      : at({ lat: lat / 1e7, lon: lon / 1e7 }, time);
  });

/** Timeline.json's raw positions. */
const signalPoints = (signals: readonly unknown[]): TrackPoint[] =>
  signals.flatMap((s) => {
    const p = field(s, "position");
    return at(parseLatLng(field(p, "LatLng")), msOf(field(p, "timestamp")));
  });

/**
 * A track from a file's text: GPX, or any of the Timeline exports.
 *
 * @throws When the text is none of them, or has no timed points.
 */
export const readTrack = (text: string, name: string): Track => {
  let track: Track;
  if (/^\s*</.test(text)) track = { points: parseGpx(text), zones: [] };
  else {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`${name} is neither GPX nor a Google Maps Timeline export`);
    }
    const segments = Array.isArray(data) ? data : list(field(data, "semanticSegments"));
    track = {
      points: [
        ...segments.flatMap(segmentPoints),
        ...signalPoints(list(field(data, "rawSignals"))),
        ...recordPoints(list(field(data, "locations"))),
      ],
      zones: zonesOf(segments),
    };
  }
  if (!track.points.length) throw new Error(`${name} has no timed points`);
  return {
    points: track.points.toSorted((a, b) => a.at - b.at),
    zones: track.zones.toSorted((a, b) => a.from - b.from),
  };
};

/** Several tracks as one. */
export const joinTracks = (tracks: readonly Track[]): Track => ({
  points: tracks.flatMap((t) => t.points).toSorted((a, b) => a.at - b.at),
  zones: tracks.flatMap((t) => t.zones).toSorted((a, b) => a.from - b.from),
});
