// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Each camera's time stream, and whether its clock agrees with the others. A page's pictures are
 * put in one stream per camera; the stream with a zone and the most pictures is the one the rest
 * are read against. A camera whose pictures line up with that stream's only once moved by some
 * hours (and, for a camera that kept no zone, given the other's) has its clock off: the shift and
 * zone that line them up, and the shared moments behind it, are its suggestion.
 *
 * A shared moment is a picture of each camera taken within minutes of each other once the shift
 * is made, and not at places far apart when both know theirs.
 *
 * A camera whose pictures keep their own GPS is read against the location history too: a clock
 * whose points meet the track only once moved is off by that much, even with no other camera to
 * compare. Each stream says how its clock stands: off, agreeing, the one read against, or
 * unknown, with nothing to compare.
 *
 * @module
 */

import { instant, wallMs } from "../../../meta/times.ts";
import { meters } from "../../../meta/geo.ts";
import type { Spot } from "./model.ts";

/** A picture of one camera beside a picture of the other, and how far apart their times are. */
export interface Moment {
  /** The picture of the stream read against. */
  readonly ref: Spot;
  /** The picture of this camera. */
  readonly own: Spot;
  /** How far apart they are once shifted, in ms. */
  readonly apart: number;
}

/** A camera's clock put right: the shift, the zone it should have kept, and why. */
export interface ClockFix {
  readonly ms: number;
  /** The zone its pictures take, for a camera that kept none. */
  readonly zone?: string;
  /** The camera read against, by name. */
  readonly against: string;
  readonly moments: readonly Moment[];
  /** What showed it: moments shared with another camera, or the pictures' GPS against the track. */
  readonly by?: "moments" | "track";
  /** By the track: how many of its pictures meet it once moved. */
  readonly met?: number;
}

/** How a camera's clock stands: off, agreeing, the one read against, or nothing to compare. */
export type ClockState = "off" | "agrees" | "ref" | "unknown";

/** A point of the location history: its moment in ms, then where. */
export type TrackPoint = readonly [at: number, lat: number, lon: number];

/** One camera's pictures, in time order. */
export interface Stream {
  /** The camera, as the scan names it; "" for pictures with no camera known. */
  readonly key: string;
  readonly name: string;
  readonly spots: readonly Spot[];
  /** The zone most of its pictures keep, if any do. */
  readonly zone?: string;
  /** How many of its pictures keep no zone. */
  readonly zoneless: number;
  /** Its clock's suggested fix, when it is off. */
  readonly fix?: ClockFix;
  /** How its clock stands, as its column head says it. */
  readonly clock?: ClockState;
}

/** How near in time two pictures are to be the same moment, first loosely, then once refined. */
export const LOOSE_MS = 8 * 60_000;
export const MATCH_MS = 3 * 60_000;

/** How far apart two pictures may be and still be the same moment, when both know their place. */
export const MOMENT_METERS = 2000;

/** The longest gap between a camera's pictures that still counts as one sitting. */
export const SITTING_GAP_MS = 45 * 60_000;

/**
 * How far a runner-up shift must be from the best to count as another answer: a camera shooting
 * to a steady rhythm lines up at many shifts, and none of them is proof.
 */
const OTHER_ANSWER_MS = 30 * 60_000;

/** The fewest shared moments a fix stands on. */
export const FEWEST_MOMENTS = 3;

/** The shifts tried: quarter hours, out to 14 hours either way. */
const SHIFTS = Array.from({ length: 113 }, (_, i) => (i - 56) * 15 * 60_000);

/** The most common of some values, or none. */
const commonest = (values: readonly (string | undefined)[]): string | undefined => {
  const n = new Map<string, number>();
  for (const v of values) if (v !== undefined) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].toSorted((a, b) => b[1] - a[1])[0]?.[0];
};

/**
 * A picture's moment, in ms: its clock reading in its own zone, or read in `zone` when it kept
 * none (as a camera's clock is set to the zone it is in), or as UTC with neither.
 */
export const momentOf = (s: Spot, zone?: string): number | undefined => {
  if (!s.taken) return undefined;
  const z = s.zone ?? zone;
  return z ? instant(s.taken, z) : wallMs(s.taken);
};

/** The first index of some sorted moments at or after one, by halves. */
const firstFrom = (sorted: readonly (readonly [number, Spot])[], at: number): number => {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid] as readonly [number, Spot])[0] < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** Whether two pictures were both placed, and near each other. */
const placedNear = (a: Spot, b: Spot): boolean =>
  a.lat !== undefined &&
  a.lon !== undefined &&
  b.lat !== undefined &&
  b.lon !== undefined &&
  meters({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }) <= MOMENT_METERS;

/** Whether two pictures are far apart, when both know their place. */
const farApart = (a: Spot, b: Spot): boolean =>
  a.lat !== undefined &&
  a.lon !== undefined &&
  b.lat !== undefined &&
  b.lon !== undefined &&
  meters({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }) > MOMENT_METERS;

/**
 * The shared moments of a camera's pictures with the stream read against, once shifted: each
 * picture of either side in one moment at most, the nearest pairs first.
 */
const momentsAt = (
  own: readonly Spot[],
  ref: readonly (readonly [number, Spot])[],
  ms: number,
  zone: string | undefined,
  within: number,
): Moment[] => {
  const pairs: Moment[] = [];
  for (const s of own) {
    const at = momentOf(s, zone);
    if (at === undefined) continue;
    for (let i = firstFrom(ref, at + ms - within); i < ref.length; i++) {
      const [t, r] = ref[i] as readonly [number, Spot];
      if (t > at + ms + within) break;
      if (!farApart(r, s)) pairs.push({ ref: r, own: s, apart: Math.abs(t - (at + ms)) });
    }
  }
  const usedRef = new Set<Spot>();
  const usedOwn = new Set<Spot>();
  return pairs
    .toSorted((x, y) => x.apart - y.apart)
    .filter((m) => {
      if (usedRef.has(m.ref) || usedOwn.has(m.own)) return false;
      usedRef.add(m.ref);
      usedOwn.add(m.own);
      return true;
    });
};

/** How many sittings some moments come from: a camera's pictures with no long gap between. */
const sittingsOf = (moments: readonly Moment[], zone: string | undefined): number => {
  const at = moments.map((m) => momentOf(m.own, zone) as number).toSorted((x, y) => x - y);
  return at.filter((t, i) => i === 0 || t - (at[i - 1] as number) > SITTING_GAP_MS).length;
};

/** The median of some numbers. */
const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/** Each camera's moments in order, kept while the camera's own list is. */
const MOMENTS = new WeakMap<Stream, readonly (readonly [number, Spot])[]>();

/** A camera's pictures with the moment each was taken, in order: worked out once a camera. */
const momentsOf = (ref: Stream): readonly (readonly [number, Spot])[] => {
  const had = MOMENTS.get(ref);
  if (had) return had;
  const sorted = ref.spots
    .flatMap((s) => {
      const at = momentOf(s, ref.zone);
      return at === undefined ? [] : [[at, s] as const];
    })
    .toSorted((a, b) => a[0] - b[0]);
  MOMENTS.set(ref, sorted);
  return sorted;
};

/** The first fix a camera has against any of some others, read in turn and no further. */
const firstFix = (own: Stream, refs: readonly Stream[]): ClockFix | undefined => {
  for (const r of refs) {
    const fix = clockFix(own, r);
    if (fix) return fix;
  }
  return undefined;
};

/**
 * The fix for a camera read against another, or none when its clock agrees (or there is too
 * little to tell): the quarter-hour shift with the most shared moments, then refined to the
 * minute by the moments' own gaps.
 */
export const clockFix = (own: Stream, ref: Stream): ClockFix | undefined => {
  // A camera that kept no zone is read in the other's, and takes it.
  const zone = own.zone ?? ref.zone;
  const refAt = momentsOf(ref);
  if (refAt.length < FEWEST_MOMENTS) return undefined;
  const scored = SHIFTS.map((ms) => [ms, momentsAt(own.spots, refAt, ms, zone, LOOSE_MS)] as const);
  const asIs = scored.find(([ms]) => ms === 0)?.[1].length ?? 0;
  const ranked = scored.toSorted(
    (a, b) => b[1].length - a[1].length || Math.abs(a[0]) - Math.abs(b[0]),
  );
  const [best, loose] = ranked[0] as (typeof scored)[number];
  if (best === 0 || loose.length < FEWEST_MOMENTS || loose.length < asIs * 2 + 1) return undefined;
  // One answer only: another shift that lines up over half as well leaves the clock unproven.
  const other = ranked.find(([ms]) => Math.abs(ms - best) > OTHER_ANSWER_MS)?.[1].length ?? 0;
  if (other * 2 > loose.length) return undefined;
  // To the minute: the gaps the loose moments leave, their middle one.
  const exact = median(
    loose.map((m) => (momentOf(m.ref, ref.zone) as number) - (momentOf(m.own, zone) as number)),
  );
  const ms = Math.round(exact / 60_000) * 60_000;
  const moments = momentsAt(own.spots, refAt, ms, zone, MATCH_MS);
  if (moments.length < FEWEST_MOMENTS) return undefined;
  // Moments from one sitting alone could be any two sittings slid together, unless the places
  // agree too.
  const placed = moments.filter((m) => placedNear(m.ref, m.own)).length;
  if (sittingsOf(moments, zone) < 2 && placed < FEWEST_MOMENTS) return undefined;
  const takesZone = !own.zone && ref.zone !== undefined;
  return {
    ms,
    ...(takesZone ? { zone: ref.zone as string } : {}),
    against: ref.name,
    moments,
  };
};

/** How near a picture's GPS point must be to the track at its moment to meet it. */
export const TRACK_METERS = 3000;

/** The longest gap between two points of the track that it is read across. */
const TRACK_GAP_MS = 30 * 60_000;

/** Where the track was at a moment, between its two nearest points; none past a gap. */
const onTrack = (
  track: readonly TrackPoint[],
  at: number,
): { lat: number; lon: number } | undefined => {
  let lo = 0;
  let hi = track.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((track[mid] as TrackPoint)[0] < at) lo = mid + 1;
    else hi = mid;
  }
  const b = track[lo];
  const a = track[lo - 1];
  if (!a || !b) {
    const end = a ?? b;
    return end && Math.abs(end[0] - at) <= TRACK_GAP_MS ? { lat: end[1], lon: end[2] } : undefined;
  }
  if (b[0] - a[0] > TRACK_GAP_MS) return undefined;
  const f = b[0] === a[0] ? 0 : (at - a[0]) / (b[0] - a[0]);
  return { lat: a[1] + (b[1] - a[1]) * f, lon: a[2] + (b[2] - a[2]) * f };
};

/** How many of some pictures' GPS points the track meets, their moments moved by `ms`. */
const metAt = (
  located: readonly (readonly [number, Spot])[],
  track: readonly TrackPoint[],
  ms: number,
): number =>
  located.filter(([at, s]) => {
    const there = onTrack(track, at + ms);
    return (
      there !== undefined &&
      meters(there, { lat: s.lat as number, lon: s.lon as number }) <= TRACK_METERS
    );
  }).length;

/**
 * A camera's clock read against the track by its own GPS points: the shift that makes them meet
 * it (80 % or more, when under half meet it as it is, and no other shift far off does nearly as
 * well, as when standing still), or `agrees` when they meet it as they are; none with too few
 * pictures with a point and a time, or no track there.
 */
export const trackClock = (
  own: Stream,
  zone: string | undefined,
  track: readonly TrackPoint[],
): ClockFix | "agrees" | undefined => {
  if (!track.length) return undefined;
  const located = own.spots.flatMap((s) => {
    const at = s.lat !== undefined && s.lon !== undefined ? momentOf(s, zone) : undefined;
    return at === undefined ? [] : [[at, s] as const];
  });
  if (located.length < FEWEST_MOMENTS) return undefined;
  const scored = SHIFTS.map((ms) => [ms, metAt(located, track, ms)] as const);
  const asIs = scored.find(([ms]) => ms === 0)?.[1] ?? 0;
  const enough = (n: number): boolean => n >= FEWEST_MOMENTS && n >= located.length * 0.8;
  if (enough(asIs)) return "agrees";
  if (asIs * 2 >= located.length) return undefined;
  const ranked = scored.toSorted((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]));
  const [best, met] = ranked[0] as (typeof scored)[number];
  if (!enough(met)) return undefined;
  const other = ranked.find(([ms]) => Math.abs(ms - best) > OTHER_ANSWER_MS)?.[1] ?? 0;
  if (other * 2 > met) return undefined;
  return {
    ms: best,
    ...(!own.zone && zone ? { zone } : {}),
    against: "",
    moments: [],
    by: "track",
    met,
  };
};

/** The name of a camera with no name known. */
export const NO_CAMERA = "";

/**
 * The pictures as one stream per camera, most pictures first, each read against the stream with
 * a zone and the most pictures for its clock, else another with a zone that proves it.
 */
export const streamsOf = (
  spots: readonly Spot[],
  unnamed: string,
  track: readonly TrackPoint[] = [],
): Stream[] => {
  // A site-only picture knows its camera by name only: it joins the camera of that name.
  const named = new Map<string, string>();
  for (const s of spots) {
    if (s.camera && s.cameraName && s.camera !== s.cameraName) named.set(s.cameraName, s.camera);
  }
  const by = new Map<string, Spot[]>();
  for (const s of spots) {
    const key = (s.cameraName && named.get(s.cameraName)) || (s.camera ?? NO_CAMERA);
    by.set(key, [...(by.get(key) ?? []), s]);
  }
  const bare: Stream[] = [...by]
    .map(([key, list]): Stream => {
      const sorted = list.toSorted((a, b) => (momentOf(a) ?? Infinity) - (momentOf(b) ?? Infinity));
      const zone = commonest(sorted.map((s) => s.zone));
      const name =
        (key === NO_CAMERA ? unnamed : commonest(sorted.map((s) => s.cameraName))) ?? key;
      const zoneless = sorted.filter((s) => s.taken && !s.zone).length;
      return zone
        ? { key, name, spots: sorted, zone, zoneless }
        : { key, name, spots: sorted, zoneless };
    })
    // Named cameras first, most pictures first; pictures with no camera last.
    .toSorted(
      (a, b) =>
        Number(a.key === NO_CAMERA) - Number(b.key === NO_CAMERA) ||
        b.spots.length - a.spots.length,
    );
  const ref = bare.find((s) => s.key !== NO_CAMERA && s.zone) ?? bare.find((s) => s.zone);
  // Each stream with how its clock stands set on it.
  const told = (s: Stream, clock: ClockState, fix?: ClockFix): Stream =>
    Object.assign({}, s, fix ? { fix, clock } : { clock });
  // Each camera against the track first: one the track proves off is no proof against another.
  const tracked = new Map(bare.map((s) => [s, trackClock(s, s.zone ?? ref?.zone, track)] as const));
  const sound = (s: Stream): boolean => {
    const read = tracked.get(s);
    return read === undefined || read === "agrees";
  };
  // The cameras another is read against: the one with the most pictures, then any other that
  // keeps a zone, those the track agrees with ahead of those it says nothing about.
  const trusted = [
    ...(ref ? [ref] : []),
    ...bare.filter((o) => o !== ref && o.zone && o.key !== NO_CAMERA),
  ]
    .filter(sound)
    .toSorted((a, b) => Number(tracked.get(b) === "agrees") - Number(tracked.get(a) === "agrees"));
  return bare.map((s): Stream => {
    if (s.key === NO_CAMERA) return s;
    const byTrack = tracked.get(s);
    if (s === ref) {
      // The one read against: put right only by its own GPS against the track.
      if (byTrack && byTrack !== "agrees") return told(s, "off", byTrack);
      return told(s, byTrack === "agrees" ? "agrees" : "ref");
    }
    // Read against each in turn: one that shares no proof with the first may share it with
    // another.
    const others = trusted.filter((o) => o !== s);
    const fix = firstFix(s, others);
    if (fix) return told(s, "off", { ...fix, by: "moments" });
    if (byTrack && byTrack !== "agrees") return told(s, "off", byTrack);
    const agrees = byTrack === "agrees" || others.some((o) => sharesAsIs(s, o));
    return told(s, agrees ? "agrees" : "unknown");
  });
};

/** Whether a camera shares enough moments with the one read against as its clock reads now. */
const sharesAsIs = (own: Stream, ref: Stream): boolean =>
  momentsAt(own.spots, momentsOf(ref), 0, own.zone ?? ref.zone, MATCH_MS).length >= FEWEST_MOMENTS;

/** The earliest year a picture's clock is believed: before it, a clock was never set. */
export const EARLIEST_YEAR = 1990;

/** How far a picture's time may be from the middle of the rest before it is flagged. */
export const FAR_MS = 400 * 86_400_000;

/**
 * The pictures whose clock reads far off: before 1990 (a clock never set, such as 1970), in the
 * future, or more than about a year from the middle of the rest (the middle of those that could
 * be right, so a camera never set doesn't move it). They are flagged so their clock is put right.
 */
export const oddTimes = (spots: readonly Spot[], now = Date.now()): Spot[] => {
  const timed = spots.flatMap((s) => (s.taken ? [[wallMs(s.taken), s] as const] : []));
  const earliest = Date.UTC(EARLIEST_YEAR, 0, 1);
  // A day's grace for the zones: a wall time can read up to 14 hours ahead of UTC.
  const latest = now + 86_400_000;
  const sorted = timed
    .map(([at]) => at)
    .filter((at) => at >= earliest && at <= latest)
    .toSorted((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)] ?? 0;
  if (!sorted.length) return timed.map(([, s]) => s);
  return timed
    .filter(([at]) => at < earliest || at > latest || Math.abs(at - mid) > FAR_MS)
    .map(([, s]) => s);
};
