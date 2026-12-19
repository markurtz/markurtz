// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What meta fix, sheet and apply share: reading a run's files (with their Lightroom sidecars),
 * working out the facts each unit of paired files should have, and writing them.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { OWNER } from "@markurtz/media-contract/files";
import { askAll, type ExifTool } from "../shared/exiftool.ts";
import { InputError, type Job, stepper } from "../shared/job.ts";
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
  type Release,
  type Row,
  same,
  setFact,
} from "./facts.ts";
import { fixable, kindOf, stemOf } from "./files.ts";
import { formatFixes, formatProblem } from "./format.ts";
import {
  fromNeighbors,
  fromNumbers,
  type Gazetteer,
  type Near,
  type Placed,
  REGION_KM,
  TOWN_KM,
  type TrackPoint,
  trackAt,
} from "./places.ts";
import { pairUp, type Unit } from "./pairs.ts";
import type { Track, ZoneSpan } from "./timeline.ts";
import { addTags, type TagSpec } from "./tags.ts";
import {
  instant,
  localAt,
  offsetAt,
  offsetIn,
  shiftLocal,
  shiftText,
  wallMs,
  zoneFor,
  zoneMinutes,
  zoneOf,
} from "./times.ts";
import { writesFor } from "./write.ts";

/** The kinds of fix a run can be limited to. */
export const FIX_KINDS = ["times", "places", "tags", "words", "format"] as const;

/** One kind of fix. */
export type FixKind = (typeof FIX_KINDS)[number];

/** The facts each kind of fix may change. */
export const FACTS_OF: Readonly<Record<FixKind, readonly Fact[]>> = {
  times: ["taken", "zone"],
  places: ["lat", "lon", "town", "state", "country", "countryCode"],
  tags: ["who", "what", "scene", "keywords", "rating", "label"],
  words: ["title", "headline", "caption", "alt", "creator", "credit", "copyright", "release"],
  format: [],
};

/** Two photos of the same moment: one from a camera, one from the phone, by their files. */
export interface ClockPair {
  readonly camera: string;
  readonly phone: string;
}

/** How a run fills gaps. */
export interface FixOptions {
  readonly only: ReadonlySet<FixKind>;
  /** Where the phone was, from GPX files and the Timeline. */
  readonly track: Track;
  readonly shiftMs?: number;
  readonly zone?: string;
  /** Pairs that set each camera's clock by the phone's. */
  readonly pairs?: readonly ClockPair[];
  /** Change a zone the place contradicts, keeping the instant (not only fill missing ones). */
  readonly rezone?: boolean;
  /** The town the run names, already found. */
  readonly place?: {
    readonly name: string;
    readonly lat: number;
    readonly lon: number;
    readonly town?: string;
    readonly state?: string;
    readonly country?: string;
    readonly countryCode?: string;
  };
  readonly near: Near;
  readonly tags: readonly TagSpec[];
  readonly title?: string;
  readonly headline?: string;
  readonly caption?: string;
  readonly alt?: string;
  readonly creator?: string;
  readonly credit?: string;
  readonly copyright?: string;
  readonly release?: Release;
}

/** The words a run can set on every file. */
export const WORD_FACTS = [
  "title",
  "headline",
  "caption",
  "alt",
  "creator",
  "credit",
  "copyright",
  "release",
] as const;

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

/** A file and what is wrong with it. */
export interface Problem {
  readonly file: string;
  readonly problem: string;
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
  readonly problems: Problem[];
  readonly unsure: string[];
  /** Facts the rounds couldn't settle. */
  readonly conflicts: Conflict[];
  /** How many rounds the fixes took. */
  readonly rounds: number;
  /** The writes for each file that changes. */
  readonly writes: {
    readonly file: string;
    readonly args: string[];
    readonly sidecar?: { readonly file: string; readonly args: string[] };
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

/**
 * Reads every file meta fixes, with the sidecars of RAW files, reporting its progress in files
 * read and stopping between batches when the job is stopped.
 */
export const readFiles = async (
  tool: ExifTool,
  files: readonly string[],
  job: Job = {},
): Promise<ReadResult> => {
  const take = files.filter((f) => fixable(kindOf(f)));
  const skipped = files.filter((f) => !fixable(kindOf(f)) && kindOf(f) !== "sidecar");
  const sides = new Map<string, string>();
  for (const f of take) {
    const s = kindOf(f) === "raw" ? sidecarOf(f) : undefined;
    if (s) sides.set(f, s);
  }
  const all = [...take, ...sides.values()];
  // Structures too, so each face region's name keeps its type.
  const args = ["-n", "-G1", "-api", "struct=2", ...READ_TAGS];
  const rows = await askAll<Row>(tool, args, all, job);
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
): { zone?: number; shiftHours?: number } => {
  const out: { zone?: number; shiftHours?: number } = {};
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
    if (fits(best[1], zoneless.length)) out.zone = best[0];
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

/** The zone a Timeline kept for a local time: one whose span holds the instant that zone gives. */
const zoneFromTimeline = (track: Track, local: string): string | undefined => {
  // Any zone puts the instant within 14 hours of the wall time read as UTC; the spans follow one
  // another in time, so only those near it are tried, by halves, and the earliest that holds wins.
  const wall = wallMs(local);
  const zones = track.zones;
  let lo = 0;
  let hi = zones.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((zones[mid] as ZoneSpan).from <= wall + 12 * 3_600_000) lo = mid + 1;
    else hi = mid;
  }
  let found: ZoneSpan | undefined;
  for (let i = lo - 1; i >= 0; i -= 1) {
    const s = zones[i] as ZoneSpan;
    if (s.to < wall - 14 * 3_600_000) break;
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
 * Runs rounds until one changes nothing, up to {@link MAX_ROUNDS}; then, with a fallback, up to
 * as many more with it until they settle again. Rounds still changing at the end of either are a
 * conflict.
 *
 * @param round Runs one round, with or without the fallback, and says whether it changed anything.
 * @returns How many rounds ran.
 */
export const inRounds = async (
  round: (n: number, fallback: boolean) => Promise<boolean>,
  hasFallback: boolean,
  settle: Settle,
): Promise<number> => {
  let n = 0;
  /** Rounds until one changes nothing: whether they settled. */
  const until = async (fallback: boolean): Promise<boolean> => {
    for (let i = 0; i < MAX_ROUNDS; i += 1) {
      n += 1;
      // oxlint-disable-next-line no-await-in-loop -- each round works on the last one's facts
      if (!(await round(n, fallback))) return true;
    }
    return false;
  };
  const settled = await until(false);
  const fell = hasFallback ? await until(true) : true;
  if (!settled || !fell)
    settle.conflicts.push({
      file: "",
      fact: "rounds",
      values: [`still changing after ${MAX_ROUNDS} rounds`],
    });
  return n;
};

/**
 * Works out what a run changes, guesses and can't fill, writing nothing.
 *
 * What the run is told comes first: a shift, a zone, a clock pair, words and tags; and what a
 * track says of the clocks. Then the facts that depend on each other are filled in rounds until a
 * round changes nothing, up to {@link MAX_ROUNDS}: places from the track, places from the same
 * camera's neighbors by file number and then from the files nearest in time, zones from places
 * (and from the Timeline's offsets), and local times from zones. A town given for the run places
 * what nothing else could, and the rounds go on. A fact that would go back to a value it had is a
 * conflict: it stays as it is, and the run reports it.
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
  const guess = (p: Planned, facts: string[], reason: string): void => {
    p.guesses.push({ file: lead(p), facts, reason, ...(round ? { round } : {}) });
  };
  const timed = planned.filter((p) => !p.unit.members.every((m) => m.info.kind === "pdf"));
  const times = options.only.has("times");
  const places = options.only.has("places");
  const track = options.track.points;

  const settle = new Settle();
  const set = (p: Planned, values: Partial<Record<RoundFact, string | number>>): boolean =>
    settle.set(p, lead(p), p.facts, values);

  // What the run is told.
  if (times) {
    const drift = clockDrift(planned, options.pairs ?? []);
    for (const p of timed) {
      const ms = (options.shiftMs ?? 0) + (drift.get(cameraKey(p) ?? "") ?? 0);
      if (ms && p.facts.taken) p.facts.taken = shiftLocal(p.facts.taken, ms);
      if (drift.get(cameraKey(p) ?? "") && p.facts.taken)
        guess(
          p,
          ["taken"],
          `its camera's clock is ${shiftText(-(drift.get(cameraKey(p) ?? "") as number))} off, by the pair of photos given`,
        );
      if (!p.facts.zone && options.zone) {
        const at = p.facts.taken ?? utcOf(p.unit);
        const z = at ? zoneFor(options.zone, at) : undefined;
        if (z) p.facts.zone = z;
      }
      // A video that kept only UTC gets its local time now, so the track fit below can move it.
      const utc = p.facts.taken ? undefined : utcOf(p.unit);
      if (utc && p.facts.zone) {
        const local = fromUtc(utc, p.facts.zone);
        p.facts.taken = options.shiftMs === undefined ? local : shiftLocal(local, options.shiftMs);
      }
    }
    const unplaced = timed.filter((p) => p.facts.lat === undefined);
    if (track.length && unplaced.length) {
      const mid = track[Math.floor(track.length / 2)] as TrackPoint;
      const there = await gazetteer.nearest(mid);
      const zoneThere =
        there?.timeZone && (there.km ?? 0) <= REGION_KM
          ? offsetAt(there.timeZone, mid.at)
          : undefined;
      // Those with a zone before the fit: only their clocks can be off by whole hours.
      const zoned = unplaced.filter((u) => u.facts.taken && u.facts.zone);
      const fit = fitTrack(
        options.track.zones.length ? zoned : unplaced,
        track,
        zoneThere ? zoneMinutes(zoneThere) : undefined,
      );
      // A Timeline keeps the phone's own zones, which the zone round reads for each picture: a
      // track that long fits every zone, so a fit would only guess.
      if (fit.zone !== undefined && !options.track.zones.length) {
        const zone = zoneOf(fit.zone);
        for (const p of unplaced.filter((u) => u.facts.taken && !u.facts.zone)) {
          p.facts.zone = zone;
          guess(p, ["zone"], `the track fits these photos' times at ${zone}`);
        }
      }
      if (fit.shiftHours !== undefined && options.shiftMs === undefined) {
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
  }
  for (const p of planned) {
    if (options.only.has("tags") && options.tags.length)
      Object.assign(p.facts, addTags(p.facts, options.tags));
    if (options.only.has("words"))
      for (const k of WORD_FACTS)
        if (options[k] !== undefined) Object.assign(p.facts, { [k]: options[k] });
  }

  // Only a place a file knows itself, or the track gives it, is lent to neighbors: a guess lent
  // on would spread the same place ever further each round.
  const known = new Set(timed.filter((p) => p.facts.lat !== undefined));

  /** Places from the track, then from file numbers, then from times; the town given last. */
  const placeRound = (fallback: boolean): void => {
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const at = momentOf(p);
      const point = at === undefined ? undefined : trackAt(track, at);
      if (point && set(p, { lat: point.lat, lon: point.lon })) {
        known.add(p);
        guess(p, ["place"], "from the track at its time");
      }
    }
    const byNumber = new Map<string, Placed[]>();
    for (const p of timed) {
      const n = fileNumberOf(lead(p));
      const cam = cameraKey(p);
      if (!known.has(p) || n === undefined || cam === undefined) continue;
      byNumber.set(cam, [
        ...(byNumber.get(cam) ?? []),
        { lat: p.facts.lat as number, lon: p.facts.lon as number, at: n, name: basename(lead(p)) },
      ]);
    }
    for (const list of byNumber.values()) list.sort((a, b) => a.at - b.at);
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const n = fileNumberOf(lead(p));
      const list = byNumber.get(cameraKey(p) ?? "");
      const lent = n === undefined || !list ? undefined : fromNumbers(n, list, options.near);
      if (lent && set(p, { lat: lent.lat, lon: lent.lon }))
        guess(p, ["place"], `the same camera's ${lent.reason}`);
    }
    const placed: Placed[] = timed
      .filter((p) => known.has(p) && momentOf(p) !== undefined)
      .map((p) => ({
        lat: p.facts.lat as number,
        lon: p.facts.lon as number,
        at: momentOf(p) as number,
        name: basename(lead(p)),
      }))
      .toSorted((a, b) => a.at - b.at);
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const at = momentOf(p);
      const lent = at === undefined ? undefined : fromNeighbors(at, placed, options.near);
      if (lent && set(p, { lat: lent.lat, lon: lent.lon })) guess(p, ["place"], lent.reason);
    }
    const place = options.place;
    if (fallback && place)
      for (const p of timed.filter((u) => u.facts.lat === undefined)) {
        set(p, { lat: place.lat, lon: place.lon });
        for (const f of ["town", "state", "country", "countryCode"] as const)
          if (!p.facts[f] && place[f]) p.facts[f] = place[f];
        guess(p, ["place"], `the center of ${place.name}, the town given`);
      }
  };

  /** Zones from places and the Timeline; with `rezone`, a zone the place contradicts too. */
  const zoneRound = async (): Promise<void> => {
    await Promise.all(
      timed.map(async (p) => {
        const at = p.facts.taken ?? utcOf(p.unit);
        if (!at) return;
        let zone: string | undefined;
        let why = "";
        if (p.facts.lat !== undefined && (!p.facts.zone || options.rezone)) {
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
        if (!zone || zone === p.facts.zone) return;
        // A zone that was wrong moves the wall time with it: the instant stays.
        const was = p.facts.zone;
        const taken =
          was && p.facts.taken
            ? localAt(instant(p.facts.taken, was), zone, p.facts.taken.includes("."))
            : p.facts.taken;
        if (set(p, { zone, ...(taken ? { taken } : {}) }))
          guess(p, was ? ["zone", "taken"] : ["zone"], why);
      }),
    );
    for (const p of timed) {
      const utc = utcOf(p.unit);
      if (!p.facts.taken && utc && p.facts.zone) {
        const local = fromUtc(utc, p.facts.zone);
        set(p, {
          taken: options.shiftMs === undefined ? local : shiftLocal(local, options.shiftMs),
        });
      }
    }
  };

  // The rounds, until one changes nothing; the town given joins only once nothing else moves.
  const rounds = await inRounds(
    async (n, fallback) => {
      round = n;
      settle.changed = false;
      if (places) placeRound(fallback);
      if (times) await zoneRound();
      return settle.changed;
    },
    places && options.place !== undefined,
    settle,
  );
  round = 0;
  const { conflicts } = settle;

  if (places)
    await Promise.all(
      timed
        .filter((u) => u.facts.lat !== undefined)
        .map(async (p) => {
          const missing = (["town", "state", "country", "countryCode"] as const).filter(
            (f) => !p.facts[f],
          );
          if (!missing.length) return;
          const town = await gazetteer.nearest({
            lat: p.facts.lat as number,
            lon: p.facts.lon as number,
          });
          const km = town?.km ?? 0;
          if (!town || km > REGION_KM) return;
          const filled: string[] = [];
          for (const f of missing) {
            if (f === "town" && km > TOWN_KM) continue;
            const v = town[f];
            if (v) {
              p.facts[f] = v;
              filled.push(f);
            }
          }
          if (filled.includes("town") && km > 10)
            guess(
              p,
              ["town"],
              `${town.town as string} is the nearest town, ${Math.round(km)} km away`,
            );
        }),
    );

  return { ...finish(planned, unsure, scope, options.only.has("format")), conflicts, rounds };
};

/**
 * How far each camera's clock is off, from pairs of photos of the same moment: one from the
 * camera, one from the phone (whose clock is set by the network). Keyed by camera.
 */
export const clockDrift = (
  planned: readonly Planned[],
  pairs: readonly ClockPair[],
): Map<string, number> => {
  const byFile = (file: string): Planned | undefined =>
    planned.find((p) => p.unit.members.some((m) => m.info.file === file));
  const out = new Map<string, number>();
  for (const pair of pairs) {
    const camera = byFile(pair.camera);
    const phone = byFile(pair.phone);
    const a = camera && momentOf(camera);
    const b = phone && momentOf(phone);
    const cam = camera && cameraKey(camera);
    if (a === undefined || b === undefined || cam === undefined)
      throw new InputError(
        `${pair.camera} and ${pair.phone} need a time and zone each, and the first its camera, to set a clock by`,
      );
    out.set(cam, b - a);
  }
  return out;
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
export const finish = (
  planned: Planned[],
  unsure: string[],
  scope: ReadonlySet<Fact>,
  format: boolean,
): Plan => {
  const changes: Change[] = [];
  const writes: Plan["writes"][number][] = [];
  const problems: Problem[] = [];
  const gaps: Gap[] = [];
  for (const p of planned) {
    const exported = p.unit.members.some((m) => m.info.kind === "image");
    const gap = gapsOf(p);
    if (gap) gaps.push(gap);
    for (const m of p.unit.members) {
      const problem = format ? formatProblem(m.info, exported) : undefined;
      if (problem) problems.push({ file: m.info.file, problem });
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
      const fixes = format ? formatFixes(m.info, OWNER) : [];
      for (const x of fixes)
        changes.push({ file: m.info.file, field: x.field, from: x.from, to: x.to });
      const w = writesFor(m.info, p.facts, changed);
      const args = [...w.file, ...fixes.map((x) => x.arg)];
      if (!args.length) continue;
      const side = m.info.sidecar;
      writes.push({
        file: m.info.file,
        args,
        ...(side && w.sidecar.length ? { sidecar: { file: side, args: w.sidecar } } : {}),
      });
    }
  }
  return {
    planned,
    changes,
    guesses: planned.flatMap((p) => p.guesses),
    gaps,
    problems,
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

/** Writes a plan's changes, a file at a time; a stopped job stops between files. */
export const writePlan = async (
  tool: ExifTool,
  plan: Plan,
  backup: boolean,
  job: Job = {},
): Promise<{ written: number; failed: Failure[] }> => {
  const step = stepper(job, plan.writes.length);
  let written = 0;
  const failed: Failure[] = [];
  const write = async (file: string, args: readonly string[]): Promise<boolean> => {
    const { out, err } = await tool.run([
      ...(backup ? [] : ["-overwrite_original"]),
      "-m",
      ...args,
      file,
    ]);
    const error = err.split("\n").find((l) => l.startsWith("Error"));
    if (error || !/\b1 image files updated/.test(out)) {
      failed.push({
        file: file,
        error: (error ?? (out.trim() || err.trim())).replace(/^Error: /, ""),
      });
      return false;
    }
    return true;
  };
  /* oxlint-disable no-await-in-loop -- one file at a time, so progress names each */
  for (const w of plan.writes) {
    const ok = await write(w.file, w.args);
    const sideOk = w.sidecar ? await write(w.sidecar.file, w.sidecar.args) : true;
    if (ok && sideOk) written += 1;
    step(w.file);
  }
  /* oxlint-enable no-await-in-loop */
  return { written, failed };
};
