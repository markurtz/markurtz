// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What Fill in and the app's edits share: reading files (with their Lightroom sidecars), working
 * out the facts each unit of paired files should have, and writing them.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { askAll, type ExifTool } from "../shared/exiftool.ts";
import { type Job, stepper } from "../shared/job.ts";
import {
  type Fact,
  FACT_NAMES,
  type Facts,
  factText,
  fromUtc,
  has,
  noFacts,
  type Read,
  READ_TAGS,
  readRow,
  type Row,
  same,
  setFact,
} from "./facts.ts";
import { fixable, kindOf, stemOf } from "./files.ts";
import {
  fromNeighbors,
  fromNumbers,
  type Gazetteer,
  type Near,
  type Placed,
  REGION_KM,
  type TrackPoint,
  trackAt,
} from "./places.ts";
import { pairUp, type Unit } from "./pairs.ts";
import type { Track, ZoneSpan } from "./timeline.ts";
import {
  instant,
  offsetAt,
  offsetIn,
  shiftLocal,
  shiftText,
  wallMs,
  zoneMinutes,
  zoneOf,
} from "./times.ts";
import { writesFor } from "./write.ts";

/** What a fill works out: times (and zones), places, or both. */
export type FixKind = "times" | "places";

/** The facts each kind of fill may change. */
export const FACTS_OF: Readonly<Record<FixKind, readonly Fact[]>> = {
  times: ["taken", "zone"],
  places: ["lat", "lon", "location", "town", "state", "country", "countryCode"],
};

/** How a fill fills gaps. */
export interface FixOptions {
  readonly only: ReadonlySet<FixKind>;
  /** Where the phone was, from GPX files and the Timeline. */
  readonly track: Track;
  readonly near: Near;
}

/** One fact of one file that changes. */
export interface Change {
  readonly file: string;
  readonly field: string;
  readonly from: string;
  readonly to: string;
}

/** A fact filled by a best guess, and why. */
export interface Guess {
  readonly file: string;
  readonly facts: readonly string[];
  readonly reason: string;
  /** Its source is sure, not a best guess: the track at the picture's time, or a zone's place. */
  readonly sure?: true;
  /** The round of the fixes that made it, for the chain of reasons. */
  readonly round?: number;
}

/** A fact the rounds would set back to a value it had, so it stays: the values it went through. */
export interface Conflict {
  readonly file: string;
  readonly fact: string;
  readonly values: readonly string[];
}

/** Facts still missing after the fixes. A town is missing where no town is within 250 km. */
export interface Gap {
  readonly file: string;
  readonly facts: readonly string[];
}

/** A unit and the facts its files should have. */
export interface Planned {
  readonly unit: Unit;
  readonly facts: Facts;
  readonly guesses: Guess[];
  /** Facts to take out of every file (a sheet's `-`). */
  readonly cleared?: ReadonlySet<Fact>;
  /** The facts this unit's edit is about, where they aren't the whole run's. */
  readonly scope?: ReadonlySet<Fact>;
}

/** Everything a run would do. */
export interface Plan {
  readonly planned: Planned[];
  readonly changes: Change[];
  readonly guesses: Guess[];
  readonly gaps: Gap[];
  readonly unsure: string[];
  /** Facts the rounds couldn't settle. */
  readonly conflicts: Conflict[];
  /** How many rounds the fixes took. */
  readonly rounds: number;
  /** The writes for each file that changes. */
  readonly writes: {
    readonly file: string;
    /** What goes into the file itself; a RAW's goes in only when RAW files are written. */
    readonly args: string[];
    /** The XMP sidecar beside a RAW, one Lightroom left or a new one, and what goes into it. */
    readonly sidecar?: { readonly file: string; readonly args: string[] };
    /** A RAW file: never written; its edits go to its sidecar. */
    readonly raw?: true;
  }[];
}

/** Files that meta read and those it left alone. */
export interface ReadResult {
  readonly reads: Read[];
  readonly skipped: string[];
}

/** A Lightroom sidecar beside a RAW file: `IMG_1.xmp` or `IMG_1.CR3.xmp`. */
export const sidecarOf = (file: string): string | undefined =>
  [
    join(dirname(file), `${stemOf(file)}.xmp`),
    join(dirname(file), `${stemOf(file)}.XMP`),
    `${file}.xmp`,
  ].find((f) => existsSync(f));

/** The sidecar made for a RAW that has none: `IMG_1.xmp`, as Lightroom names its own. */
export const newSidecarOf = (file: string): string => join(dirname(file), `${stemOf(file)}.xmp`);

/** A RAW's facts with its sidecar's over them: Lightroom keeps its edits in the sidecar. */
const withSidecar = (raw: Read, side: Read, path: string): Read => {
  const facts = { ...raw.facts };
  const sources = { ...raw.sources };
  for (const f of FACT_NAMES)
    if (has(side.facts, f)) {
      setFact(facts, f, side.facts[f]);
      sources[f] = `sidecar ${side.sources[f] ?? ""}`.trim();
    }
  return {
    info: {
      ...raw.info,
      sidecar: path,
      tree: side.info.tree.length ? side.info.tree : raw.info.tree,
    },
    facts,
    sources,
  };
};

// Structures too, so each face region's name keeps its type.
const READ_ARGS = ["-n", "-G1", "-api", "struct=2", ...READ_TAGS];

/** The files a read asks exiftool of: those meta fixes, and the sidecars of the RAWs. */
const asked = (files: readonly string[]) => {
  const take = files.filter((f) => fixable(kindOf(f)));
  const sides = new Map<string, string>();
  for (const f of take) {
    const s = kindOf(f) === "raw" ? sidecarOf(f) : undefined;
    if (s) sides.set(f, s);
  }
  return { take, sides, all: [...take, ...sides.values()] };
};

/**
 * How many files a read of these still has to ask exiftool of: what its progress counts. A tool
 * that remembers its answers has none to ask of a library it has read.
 */
export const unreadOf = (tool: ExifTool, files: readonly string[]): number =>
  tool.unread(READ_ARGS, asked(files).all).length;

/**
 * Reads every file meta fixes, with the sidecars of RAW files, reporting its progress in files
 * it had to ask of and stopping between batches when the job is stopped.
 */
export const readFiles = async (
  tool: ExifTool,
  files: readonly string[],
  job: Job = {},
): Promise<ReadResult> => {
  const { take, sides, all } = asked(files);
  const skipped = files.filter((f) => !fixable(kindOf(f)) && kindOf(f) !== "sidecar");
  const rows = await askAll<Row>(tool, READ_ARGS, all, job);
  const byFile = new Map(rows.map((r) => [String(r["SourceFile"]), readRow(r)]));
  const reads = take.flatMap((f) => {
    const r = byFile.get(f);
    if (!r) return [];
    const s = sides.get(f);
    const sr = s ? byFile.get(s) : undefined;
    return [s && sr ? withSidecar(r, sr, s) : r];
  });
  const unread = take.filter((f) => !byFile.has(f));
  return { reads, skipped: [...skipped, ...unread] };
};

/** The facts of a unit: for each fact, the first member's that has it (the export leads). */
export const merged = (unit: Unit): Facts => {
  const facts = noFacts();
  for (const f of FACT_NAMES) {
    const from = unit.members.find((m) => has(m.facts, f));
    if (from) setFact(facts, f, from.facts[f]);
  }
  return facts;
};

/** The UTC time a unit's video kept, if that is all it has. */
const utcOf = (unit: Unit): string | undefined => unit.members.find((m) => m.info.utc)?.info.utc;

/** A unit's capture time as an instant: its local time and zone, or the UTC time a video kept. */
const momentOf = (p: Planned): number | undefined => {
  if (p.facts.taken && p.facts.zone) return instant(p.facts.taken, p.facts.zone);
  const utc = p.facts.taken ? undefined : utcOf(p.unit);
  return utc ? wallMs(utc) : undefined;
};

/** Of some units with a time and zone, the one taken nearest an instant. */
const nearestTo = (zoned: readonly Planned[], at: number): Planned | undefined => {
  let best: Planned | undefined;
  let gap = Infinity;
  for (const z of zoned) {
    const away = Math.abs((momentOf(z) as number) - at);
    if (away < gap) [best, gap] = [z, away];
  }
  return best;
};

/** Whole and half hours from -12:00 to +14:00, in minutes. */
const ZONES = Array.from({ length: 53 }, (_, i) => (i - 24) * 30);

/** How well instants fit a track: how many it places, and how many fall between its ends. */
const fitScore = (track: readonly TrackPoint[], instants: readonly number[]): [number, number] => {
  const start = track[0]?.at ?? 0;
  const end = track.at(-1)?.at ?? 0;
  return [
    instants.filter((at) => trackAt(track, at)).length,
    instants.filter((at) => at >= start && at <= end).length,
  ];
};

/** Whether enough of the files fit: 80 %. */
const fits = (n: number, total: number): boolean => total > 0 && n / total >= 0.8;

/**
 * What a track says about clocks: for files with no zone, the zone that puts at least 80 % of
 * them on the track (where several do: the zone where the track is, then a whole hour, then the
 * one that puts most inside the track's span); for files with one, a whole-hour error that does,
 * when under half fit as they are.
 */
const fitTrack = (
  items: readonly Planned[],
  track: readonly TrackPoint[],
  local: number | undefined,
): { zone?: number; zones?: number[]; shiftHours?: number } => {
  const out: { zone?: number; zones?: number[]; shiftHours?: number } = {};
  const zoneless = items.filter((i) => i.facts.taken && !i.facts.zone);
  if (zoneless.length) {
    const scored = ZONES.map((z) => {
      const at = zoneless.map((i) => instant(i.facts.taken as string, zoneOf(z)));
      const [onIt, inside] = fitScore(track, at);
      return [z, onIt, inside] as const;
    }).toSorted(
      (a, b) =>
        b[1] - a[1] ||
        Number(b[0] === local) - Number(a[0] === local) ||
        Number(b[0] % 60 === 0) - Number(a[0] % 60 === 0) ||
        b[2] - a[2],
    );
    const best = scored[0] as readonly [number, number, number];
    if (fits(best[1], zoneless.length)) {
      out.zone = best[0];
      // Every zone that fits as well, best first: a short span of pictures fits many.
      out.zones = scored.filter((z) => z[1] === best[1]).map((z) => z[0]);
    }
  }
  const zoned = items.filter((i) => i.facts.zone && momentOf(i) !== undefined);
  const onTrack = zoned.filter((i) => trackAt(track, momentOf(i) as number)).length;
  if (zoned.length && onTrack / zoned.length < 0.5)
    for (let h = 1; h <= 14 && out.shiftHours === undefined; h += 1)
      for (const s of [h, -h]) {
        const n = zoned.filter((i) =>
          trackAt(track, (momentOf(i) as number) + s * 3_600_000),
        ).length;
        if (out.shiftHours === undefined && fits(n, zoned.length)) out.shiftHours = s;
      }
  return out;
};

/**
 * Of the zones a track fits some pictures at, best first, the one the track's own places keep: at
 * that zone, the track puts each picture where the zone is kept (a town near enough to know its
 * zone). One the places say nothing of (all at sea) stands only when it is the one zone that fits.
 * None when none agrees, so a fit never guesses a zone hours from where it puts the pictures.
 */
const agreeingZone = async (
  pictures: readonly Planned[],
  zones: readonly number[],
  track: readonly TrackPoint[],
  gazetteer: Gazetteer,
): Promise<string | undefined> => {
  /* oxlint-disable no-await-in-loop -- the best zone first, stopping at the first that agrees */
  for (const minutes of zones) {
    const zone = zoneOf(minutes);
    let known = 0;
    let agree = 0;
    for (const p of pictures) {
      const at = instant(p.facts.taken as string, zone);
      const where = trackAt(track, at);
      const there = where ? await gazetteer.nearest(where) : undefined;
      if (!there?.timeZone || (there.km ?? 0) > REGION_KM) continue;
      known += 1;
      if (offsetAt(there.timeZone, at) === zone) agree += 1;
    }
    if (known ? agree === known : zones.length === 1) return zone;
  }
  /* oxlint-enable no-await-in-loop */
  return undefined;
};

/** The facts a fix kind covers, as a set. */
const inScope = (only: ReadonlySet<FixKind>): Set<Fact> =>
  new Set([...only].flatMap((k) => FACTS_OF[k]));

/** The camera a unit's files came from: its serial, else its make and model. */
export const cameraKey = (p: Planned): string | undefined => {
  const raw = p.unit.members.find((m) => m.info.serial ?? m.info.model)?.info;
  return raw?.serial ?? (raw?.model ? `${raw.make ?? ""} ${raw.model}`.trim() : undefined);
};

/** The number a camera gave a file, from its name: `IMG_0412.CR3` is 412. */
export const fileNumberOf = (file: string): number | undefined => {
  const digits = /(\d+)(?!.*\d)/.exec(stemOf(basename(file)))?.[1];
  return digits === undefined ? undefined : Number(digits);
};

/** For each of a track's zone spans, the latest end of it and every span before it. */
const latestEnds = new WeakMap<readonly ZoneSpan[], readonly number[]>();

/** The latest end among a track's spans up to each one: none before it ends later. */
const endsOf = (zones: readonly ZoneSpan[]): readonly number[] => {
  let ends = latestEnds.get(zones);
  if (!ends) {
    let latest = -Infinity;
    ends = zones.map((s) => {
      latest = Math.max(latest, s.to);
      return latest;
    });
    latestEnds.set(zones, ends);
  }
  return ends;
};

/** The zone a Timeline kept for a local time: one whose span holds the instant that zone gives. */
const zoneFromTimeline = (track: Track, local: string): string | undefined => {
  // Any zone puts the instant within 14 hours of the wall time read as UTC; the spans are in the
  // order they start, so only those that start by then are tried, and the earliest that holds
  // wins. A long span can end after shorter ones that start later, so the walk back stops only
  // where no span before ends late enough, never at the first that ended too early.
  const wall = wallMs(local);
  const zones = track.zones;
  const ends = endsOf(zones);
  let lo = 0;
  let hi = zones.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((zones[mid] as ZoneSpan).from <= wall + 12 * 3_600_000) lo = mid + 1;
    else hi = mid;
  }
  let found: ZoneSpan | undefined;
  for (let i = lo - 1; i >= 0; i -= 1) {
    if ((ends[i] as number) < wall - 14 * 3_600_000) break;
    const s = zones[i] as ZoneSpan;
    const at = instant(local, zoneOf(s.minutes));
    if (s.from <= at && at <= s.to) found = s;
  }
  return found ? zoneOf(found.minutes) : undefined;
};

/** The most rounds a run works through before it stops and reports what still moves. */
export const MAX_ROUNDS = 5;

/** The facts the rounds fill or change, one value each. */
type RoundFact = "taken" | "zone" | "lat" | "lon";

/**
 * Keeps the values the rounds give facts: a value a fact had before, coming back, is a conflict,
 * so the fact stays as it is and the run reports it, instead of going round for ever.
 */
export class Settle {
  readonly conflicts: Conflict[] = [];
  /** Whether anything changed since this was last set false. */
  changed = false;
  private readonly seen = new Map<object, Map<string, unknown[]>>();

  /**
   * Sets facts of one thing, unless one would go back to an earlier value.
   *
   * @returns Whether they changed.
   */
  set(
    owner: object,
    file: string,
    facts: object,
    values: Readonly<Record<string, unknown>>,
  ): boolean {
    const now = facts as Record<string, unknown>;
    const mine = this.seen.get(owner) ?? new Map<string, unknown[]>();
    this.seen.set(owner, mine);
    const fresh = Object.entries(values).filter(([f, v]) => now[f] !== v);
    if (!fresh.length) return false;
    const back = fresh.find(([f, v]) => mine.get(f)?.includes(v));
    if (back) {
      const [fact] = back;
      if (!this.conflicts.some((c) => c.file === file && c.fact === fact))
        this.conflicts.push({
          file,
          fact,
          values: [...(mine.get(fact) ?? []), now[fact]].map(String),
        });
      return false;
    }
    for (const [f, v] of fresh) {
      mine.set(f, [...(mine.get(f) ?? []), now[f]]);
      now[f] = v;
    }
    this.changed = true;
    return true;
  }
}

/**
 * Runs rounds until one changes nothing, up to {@link MAX_ROUNDS}; rounds still changing then
 * are a conflict.
 *
 * @param round Runs one round and says whether it changed anything.
 * @returns How many rounds ran.
 */
export const inRounds = async (
  round: (n: number) => Promise<boolean>,
  settle: Settle,
): Promise<number> => {
  for (let n = 1; n <= MAX_ROUNDS; n += 1)
    // oxlint-disable-next-line no-await-in-loop -- each round works on the last one's facts
    if (!(await round(n))) return n;
  settle.conflicts.push({
    file: "",
    fact: "rounds",
    values: [`still changing after ${MAX_ROUNDS} rounds`],
  });
  return MAX_ROUNDS;
};

/**
 * Works out what a fill changes, guesses and can't fill, writing nothing.
 *
 * What a track says of the clocks comes first. Then the facts that depend on each other are
 * filled in rounds until a round changes nothing, up to {@link MAX_ROUNDS}: places from the
 * track, places from the same camera's neighbors by file number and then from the files nearest
 * in time, zones from places (and from the Timeline's offsets) for files with none, and local
 * times from zones. A fact that would go back to a value it had is a conflict: it stays as it is,
 * and the run reports it.
 */
export const planFix = async (
  reads: readonly Read[],
  options: FixOptions,
  gazetteer: Gazetteer,
): Promise<Plan> => {
  const { units, unsure } = pairUp(reads);
  const scope = inScope(options.only);
  const planned: Planned[] = units.map((unit) => ({ unit, facts: merged(unit), guesses: [] }));
  const lead = (p: Planned): string => p.unit.members[0]?.info.file ?? "";
  let round = 0;
  const guess = (p: Planned, facts: string[], reason: string, sure = false): void => {
    p.guesses.push({
      file: lead(p),
      facts,
      reason,
      ...(sure ? { sure: true as const } : {}),
      ...(round ? { round } : {}),
    });
  };
  const timed = planned.filter((p) => !p.unit.members.every((m) => m.info.kind === "pdf"));
  const times = options.only.has("times");
  const places = options.only.has("places");
  const track = options.track.points;

  const settle = new Settle();
  const set = (p: Planned, values: Partial<Record<RoundFact, string | number>>): boolean =>
    settle.set(p, lead(p), p.facts, values);

  if (times) {
    // A film that kept UTC and a zone but no local time gets it now, so the track fit below can
    // move it with the camera's other files.
    for (const p of timed) {
      const utc = p.facts.taken ? undefined : utcOf(p.unit);
      if (utc && p.facts.zone) p.facts.taken = fromUtc(utc, p.facts.zone);
    }
    const unplaced = timed.filter((p) => p.facts.lat === undefined);
    if (track.length && unplaced.length) {
      // A Timeline keeps the phone's own zones, which the zone round reads for each picture: a
      // track that long fits every zone, so a fit would only guess, and only clocks are fitted.
      const clocksOnly = options.track.zones.length > 0;
      let local: number | undefined;
      if (!clocksOnly) {
        const mid = track[Math.floor(track.length / 2)] as TrackPoint;
        const there = await gazetteer.nearest(mid);
        const zoneThere =
          there?.timeZone && (there.km ?? 0) <= REGION_KM
            ? offsetAt(there.timeZone, mid.at)
            : undefined;
        if (zoneThere) local = zoneMinutes(zoneThere);
      }
      // Each camera by itself: a clock is one camera's own, so one that is hours off neither
      // moves another's right times nor hides among them. A film moves with its camera's files.
      /* oxlint-disable no-await-in-loop -- one camera at a time, each asking about its zone */
      for (const camera of Map.groupBy(unplaced, (u) => cameraKey(u) ?? "").values()) {
        // Those with a zone before the fit: only their clocks can be off by whole hours.
        const zoned = camera.filter((u) => u.facts.taken && u.facts.zone);
        const fit = fitTrack(clocksOnly ? zoned : camera, track, local);
        if (fit.zone !== undefined && !clocksOnly) {
          const zoneless = camera.filter((u) => u.facts.taken && !u.facts.zone);
          const zone = await agreeingZone(zoneless, fit.zones ?? [fit.zone], track, gazetteer);
          if (zone !== undefined)
            for (const p of zoneless) {
              p.facts.zone = zone;
              guess(p, ["zone"], `the track fits these photos' times at ${zone}`);
            }
        }
        if (fit.shiftHours !== undefined) {
          const ms = fit.shiftHours * 3_600_000;
          for (const p of zoned) {
            p.facts.taken = shiftLocal(p.facts.taken as string, ms);
            guess(
              p,
              ["taken"],
              `the camera clock looks ${shiftText(ms)} off: the track fits only after moving it`,
            );
          }
        }
      }
      /* oxlint-enable no-await-in-loop */
    }
  }
  // Only a place a file knows itself, or the track gives it, is lent to neighbors: a guess lent
  // on would spread the same place ever further each round.
  const known = new Set(timed.filter((p) => p.facts.lat !== undefined));

  /** Places from the track, then from file numbers, then from times. */
  const placeRound = (): void => {
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const at = momentOf(p);
      const point = at === undefined ? undefined : trackAt(track, at);
      if (point && set(p, { lat: point.lat, lon: point.lon })) {
        known.add(p);
        guess(p, ["place"], "from the track at its time", true);
      }
    }
    const byNumber = new Map<string, Placed[]>();
    for (const p of timed) {
      const n = fileNumberOf(lead(p));
      const cam = cameraKey(p);
      if (!known.has(p) || n === undefined || cam === undefined) continue;
      // One camera's pictures are compared by its own clock readings, zone or none.
      const when = p.facts.taken ? wallMs(p.facts.taken) : undefined;
      const day = p.facts.taken?.slice(0, 10);
      byNumber.set(cam, [
        ...(byNumber.get(cam) ?? []),
        {
          lat: p.facts.lat as number,
          lon: p.facts.lon as number,
          at: n,
          name: basename(lead(p)),
          ...(when !== undefined ? { when } : {}),
          ...(day ? { day } : {}),
        },
      ]);
    }
    for (const list of byNumber.values()) list.sort((a, b) => a.at - b.at);
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const n = fileNumberOf(lead(p));
      const list = byNumber.get(cameraKey(p) ?? "");
      // A neighbor lends only on the same day and within hours: never across a night at sea.
      const when = p.facts.taken ? wallMs(p.facts.taken) : undefined;
      const day = p.facts.taken?.slice(0, 10);
      const moment = when !== undefined && day ? { when, day } : undefined;
      const lent =
        n === undefined || !list || !moment
          ? undefined
          : fromNumbers(n, list, options.near, moment);
      if (lent && set(p, { lat: lent.lat, lon: lent.lon }))
        guess(p, ["place"], `the same camera's ${lent.reason}`);
    }
    const placed: Placed[] = timed
      .filter((p) => known.has(p) && momentOf(p) !== undefined)
      .map((p): Placed => {
        const one: { -readonly [K in keyof Placed]: Placed[K] } = {
          lat: p.facts.lat as number,
          lon: p.facts.lon as number,
          at: momentOf(p) as number,
          name: basename(lead(p)),
        };
        if (p.facts.taken) one.day = p.facts.taken.slice(0, 10);
        return one;
      })
      .toSorted((a, b) => a.at - b.at);
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const at = momentOf(p);
      const lent =
        at === undefined
          ? undefined
          : fromNeighbors(at, placed, options.near, p.facts.taken?.slice(0, 10));
      if (lent && set(p, { lat: lent.lat, lon: lent.lon })) guess(p, ["place"], lent.reason);
    }
  };

  /** Zones from places, else from the Timeline. */
  const zoneRound = async (): Promise<void> => {
    await Promise.all(
      timed.map(async (p) => {
        const at = p.facts.taken ?? utcOf(p.unit);
        if (!at) return;
        let zone: string | undefined;
        let why = "";
        if (p.facts.lat !== undefined && !p.facts.zone) {
          const town = await gazetteer.nearest({ lat: p.facts.lat, lon: p.facts.lon as number });
          // At the instant where it is known (a zone already, or a film's UTC time): a wall time
          // in the hour a fall-back repeats has two offsets.
          const ms = momentOf(p);
          zone =
            town?.timeZone && (town.km ?? 0) <= REGION_KM
              ? ms === undefined
                ? offsetIn(town.timeZone, at)
                : offsetAt(town.timeZone, ms)
              : undefined;
          why = `the time zone where it was taken (${town?.timeZone ?? ""})`;
        }
        if (!zone && !p.facts.zone && p.facts.taken) {
          zone = zoneFromTimeline(options.track, p.facts.taken);
          why = "the phone's time zone in the Timeline then";
        }
        if (zone && set(p, { zone })) guess(p, ["zone"], why, true);
      }),
    );
    // A video that kept only a UTC time, with no place to read a zone from, is shown in the zone
    // of the file taken nearest it: its own camera's first, so a phone's videos follow its photos.
    const zoned = timed.filter((p) => p.facts.taken && p.facts.zone);
    for (const p of timed) {
      const at = p.facts.taken || p.facts.zone ? undefined : momentOf(p);
      if (at === undefined) continue;
      const cam = cameraKey(p);
      const own = cam === undefined ? [] : zoned.filter((z) => cameraKey(z) === cam);
      const near = nearestTo(own.length ? own : zoned, at);
      if (near?.facts.zone && set(p, { zone: near.facts.zone }))
        guess(p, ["zone"], `the time zone of ${basename(lead(near))}, taken nearest it`);
    }
    for (const p of timed) {
      const utc = utcOf(p.unit);
      if (!p.facts.taken && utc && p.facts.zone) set(p, { taken: fromUtc(utc, p.facts.zone) });
    }
  };

  // The rounds, until one changes nothing.
  const rounds = await inRounds(async (n) => {
    round = n;
    settle.changed = false;
    if (places) placeRound();
    if (times) await zoneRound();
    return settle.changed;
  }, settle);
  round = 0;
  const { conflicts } = settle;

  if (places)
    await Promise.all(
      timed
        .filter((u) => u.facts.lat !== undefined)
        .map(async (p) => {
          // A picture named already, by a town or a named place, keeps its name: only its region
          // and country are filled.
          const named = Boolean(p.facts.town || p.facts.location);
          const missing = (
            named
              ? (["state", "country", "countryCode"] as const)
              : (["location", "town", "state", "country", "countryCode"] as const)
          ).filter((f) => !p.facts[f]);
          if (!missing.length) return;
          // The place service names it once per spot (a town within 25 km, a harbour, a sea);
          // offline, exiftool's towns within 25 km, else the country its outline gives.
          const at = await gazetteer.nameAt({
            lat: p.facts.lat as number,
            lon: p.facts.lon as number,
          });
          if (!at) return;
          const filled: string[] = [];
          for (const f of missing) {
            const v = at[f];
            if (v) {
              p.facts[f] = v;
              filled.push(f);
            }
          }
          const name = at.location ?? at.town;
          if (name && (filled.includes("town") || filled.includes("location")) && (at.km ?? 0) > 10)
            guess(
              p,
              [at.town ? "town" : "location"],
              `${name} is the nearest named place, ${Math.round(at.km ?? 0)} km away`,
            );
        }),
    );

  return { ...finish(planned, unsure, scope), conflicts, rounds };
};

/** The facts a unit still lacks: a PDF its title; a picture or film its time, place and alt text. */
const gapsOf = (p: Planned): Gap | undefined => {
  const f = p.facts;
  const lead = p.unit.members[0] as Read;
  const missing: string[] =
    lead.info.kind === "pdf"
      ? f.title
        ? []
        : ["title"]
      : [
          ...(f.taken ? [] : ["taken"]),
          ...(f.zone ? [] : ["zone"]),
          ...(f.lat === undefined ? ["place"] : f.country ? [] : ["town"]),
          ...(f.alt ? [] : ["alt"]),
        ];
  return missing.length ? { file: lead.info.file, facts: missing } : undefined;
};

/** Turns planned facts into each file's changes and writes. */
export const finish = (planned: Planned[], unsure: string[], scope: ReadonlySet<Fact>): Plan => {
  const changes: Change[] = [];
  const writes: Plan["writes"][number][] = [];
  const gaps: Gap[] = [];
  for (const p of planned) {
    const gap = gapsOf(p);
    if (gap) gaps.push(gap);
    for (const m of p.unit.members) {
      const changed = new Set<Fact>(
        [...(p.scope ?? scope)].filter(
          (f) =>
            (has(p.facts, f) || (p.cleared?.has(f) === true && has(m.facts, f))) &&
            !same(m.facts[f], p.facts[f]),
        ),
      );
      if (m.info.kind === "pdf")
        for (const f of FACTS_OF.times.concat(FACTS_OF.places)) changed.delete(f);
      for (const f of changed)
        changes.push({
          file: m.info.file,
          field: f,
          from: factText(m.facts, f),
          to: factText(p.facts, f),
        });
      const w = writesFor(m.info, p.facts, changed);
      const args = w.file;
      if (!args.length) continue;
      // A RAW's edits go beside it: into the sidecar Lightroom left, or a new one of its name.
      const raw = m.info.kind === "raw";
      const side = m.info.sidecar ?? (raw ? newSidecarOf(m.info.file) : undefined);
      writes.push({
        file: m.info.file,
        args,
        ...(side && w.sidecar.length ? { sidecar: { file: side, args: w.sidecar } } : {}),
        ...(raw ? { raw: true as const } : {}),
      });
    }
  }
  return {
    planned,
    changes,
    guesses: planned.flatMap((p) => p.guesses),
    gaps,
    unsure,
    conflicts: [],
    rounds: 0,
    writes,
  };
};

/** A file that could not be written, and exiftool's reason. */
export interface Failure {
  readonly file: string;
  readonly error: string;
}

/** What a write of a plan did: the files written, those that failed, and why it stopped early. */
export interface Written {
  readonly written: number;
  readonly failed: Failure[];
  /** The files written whole, each with its sidecar if it has one. */
  readonly done: readonly string[];
  /** Why it stopped before the last file, when it was stopped: the files after wait. */
  readonly stopped?: unknown;
}

/**
 * How exiftool replaces a file it writes. On a Mac, in place: the file keeps its creation date,
 * its Finder tags and its other attributes, which a new file moved over it would lose.
 */
export const overwriteFlag = (platform: string = process.platform): string =>
  platform === "darwin" ? "-overwrite_original_in_place" : "-overwrite_original";

/** How a plan is written. */
export interface WriteOptions {
  /** The system written on, in place of the real one (for tests). */
  readonly platform?: string;
}

/**
 * Writes a plan's changes, a file at a time; a stopped job stops between files, and says what it
 * did up to there rather than throwing it away. `before` hears each file just before it is
 * written, so what puts it back can be kept first. A run of exiftool that fails, or dies, fails
 * its file alone.
 *
 * A RAW file is never written: its edits go into the XMP sidecar beside it, made when it has
 * none. Every other file is written itself.
 */
export const writePlan = async (
  tool: ExifTool,
  plan: Plan,
  job: Job = {},
  before?: (write: Plan["writes"][number]) => void,
  options: WriteOptions = {},
): Promise<Written> => {
  const flag = overwriteFlag(options.platform);
  const step = stepper(job, plan.writes.length);
  let written = 0;
  const failed: Failure[] = [];
  const done: string[] = [];
  const write = async (file: string, args: readonly string[]): Promise<boolean> => {
    let said: { out: string; err: string };
    try {
      said = await tool.run([flag, "-m", ...args, file]);
    } catch (error) {
      failed.push({ file, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
    const { out, err } = said;
    const error = err.split("\n").find((l) => l.startsWith("Error"));
    if (error || !/\b1 image files (updated|created)/.test(out)) {
      failed.push({
        file: file,
        error: (error ?? (out.trim() || err.trim())).replace(/^Error: /, ""),
      });
      return false;
    }
    return true;
  };
  /* oxlint-disable no-await-in-loop -- one file at a time, so progress names each */
  try {
    for (const w of plan.writes) {
      before?.(w);
      // A RAW is never written: its edits go beside it. One with nothing to put beside it is left
      // as it is, and named.
      if (w.raw && !w.sidecar) {
        failed.push({ file: w.file, error: "its edits can't go in a file beside it" });
        step(w.file);
        continue;
      }
      const to = w.raw === true && w.sidecar ? w.sidecar : w;
      const ok = await write(to.file, to.args);
      if (ok) {
        written += 1;
        done.push(w.file);
      }
      step(w.file);
    }
  } catch (stop) {
    // Asked to stop between files: what was written stands, and is said.
    if (!job.signal?.aborted) throw stop;
    return { written, failed, done, stopped: stop };
  }
  /* oxlint-enable no-await-in-loop */
  return { written, failed, done };
};
