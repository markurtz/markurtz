// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What meta fix, sheet and apply share: reading a run's files (with their Lightroom sidecars),
 * working out the facts each unit of paired files should have, and writing them.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { ExifTool } from "../shared/exiftool.ts";
import type { Progress } from "../shared/output.ts";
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
  type Gazetteer,
  type Near,
  type Placed,
  REGION_KM,
  TOWN_KM,
  type TrackPoint,
  trackAt,
} from "./places.ts";
import { pairUp, type Unit } from "./pairs.ts";
import { addTags, type TagSpec } from "./tags.ts";
import {
  instant,
  offsetIn,
  shiftLocal,
  shiftText,
  wallMs,
  zoneFor,
  zoneMinutes,
  zoneOf,
} from "./times.ts";
import { writesFor } from "./write.ts";

/** Who a PDF with no author is by. */
export const OWNER = "Mark Kurtz";

/** The kinds of fix `--only` picks from. */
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

/** How a run fills gaps. */
export interface FixOptions {
  readonly only: ReadonlySet<FixKind>;
  readonly track: readonly TrackPoint[];
  readonly shiftMs?: number;
  readonly zone?: string;
  /** The town `--place` named, already found. */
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

/** The words `media meta fix` can set on every file. */
export const WORD_FLAGS = [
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
}

/** Facts still missing after the fixes, and what would fill them. */
export interface Gap {
  readonly file: string;
  readonly facts: readonly string[];
  readonly fix: string;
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
}

/** Everything a run would do. */
export interface Plan {
  readonly planned: Planned[];
  readonly changes: Change[];
  readonly guesses: Guess[];
  readonly gaps: Gap[];
  readonly problems: Problem[];
  readonly unsure: string[];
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

/** Reads every file meta fixes, 200 to a command, with the sidecars of RAW files. */
export const readFiles = async (tool: ExifTool, files: readonly string[]): Promise<ReadResult> => {
  const take = files.filter((f) => fixable(kindOf(f)));
  const skipped = files.filter((f) => !fixable(kindOf(f)) && kindOf(f) !== "sidecar");
  const sides = new Map<string, string>();
  for (const f of take) {
    const s = kindOf(f) === "raw" ? sidecarOf(f) : undefined;
    if (s) sides.set(f, s);
  }
  const all = [...take, ...sides.values()];
  const rows: Row[] = [];
  for (let i = 0; i < all.length; i += 200)
    // oxlint-disable-next-line no-await-in-loop -- one exiftool takes its commands in turn
    rows.push(...(await tool.json<Row>(["-n", "-G1", ...READ_TAGS, ...all.slice(i, i + 200)])));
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

/** A path as people see it: from where the command was typed. */
export const shown = (file: string): string => relative(process.cwd(), file) || file;

/** Works out what a run changes, guesses and can't fill, writing nothing. */
export const planFix = async (
  reads: readonly Read[],
  options: FixOptions,
  gazetteer: Gazetteer,
): Promise<Plan> => {
  const { units, unsure } = pairUp(reads);
  const scope = inScope(options.only);
  const planned: Planned[] = units.map((unit) => ({ unit, facts: merged(unit), guesses: [] }));
  const lead = (p: Planned): string => shown(p.unit.members[0]?.info.file ?? "");
  const guess = (p: Planned, facts: string[], reason: string): void => {
    p.guesses.push({ file: lead(p), facts, reason });
  };
  const timed = planned.filter((p) => !p.unit.members.every((m) => m.info.kind === "pdf"));

  if (options.only.has("times")) {
    for (const p of timed) {
      if (options.shiftMs !== undefined && p.facts.taken)
        p.facts.taken = shiftLocal(p.facts.taken, options.shiftMs);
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
  }

  if (options.only.has("places") || options.only.has("times")) {
    const unplaced = timed.filter((p) => p.facts.lat === undefined);
    if (options.track.length && unplaced.length && options.only.has("times")) {
      const mid = options.track[Math.floor(options.track.length / 2)] as TrackPoint;
      const there = await gazetteer.nearest(mid);
      const zoneThere =
        there?.timeZone && (there.km ?? 0) <= REGION_KM
          ? offsetIn(there.timeZone, new Date(mid.at).toISOString().slice(0, 19).replace("T", " "))
          : undefined;
      const fit = fitTrack(unplaced, options.track, zoneThere ? zoneMinutes(zoneThere) : undefined);
      if (fit.zone !== undefined) {
        const zone = zoneOf(fit.zone);
        for (const p of unplaced.filter((u) => u.facts.taken && !u.facts.zone)) {
          p.facts.zone = zone;
          guess(p, ["zone"], `the track fits these photos' times at ${zone}`);
        }
      }
      if (fit.shiftHours !== undefined && options.shiftMs === undefined) {
        const ms = fit.shiftHours * 3_600_000;
        for (const p of unplaced.filter((u) => u.facts.taken && u.facts.zone)) {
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

  if (options.only.has("places")) {
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const at = momentOf(p);
      const point = at === undefined ? undefined : trackAt(options.track, at);
      if (point) {
        p.facts.lat = point.lat;
        p.facts.lon = point.lon;
      }
    }
    const placed: Placed[] = timed
      .filter((p) => p.facts.lat !== undefined && momentOf(p) !== undefined)
      .map((p) => ({
        lat: p.facts.lat as number,
        lon: p.facts.lon as number,
        at: momentOf(p) as number,
        name: basename(p.unit.members[0]?.info.file ?? ""),
      }))
      .toSorted((a, b) => a.at - b.at);
    for (const p of timed.filter((u) => u.facts.lat === undefined)) {
      const at = momentOf(p);
      const lent = at === undefined ? undefined : fromNeighbors(at, placed, options.near);
      if (lent) {
        p.facts.lat = lent.lat;
        p.facts.lon = lent.lon;
        guess(p, ["place"], lent.reason);
      }
    }
    const place = options.place;
    if (place)
      for (const p of timed.filter((u) => u.facts.lat === undefined)) {
        p.facts.lat = place.lat;
        p.facts.lon = place.lon;
        for (const f of ["town", "state", "country", "countryCode"] as const)
          if (!p.facts[f] && place[f]) p.facts[f] = place[f];
        guess(p, ["place"], `the center of ${place.name}, from --place`);
      }
  }

  // Zones from places, and local times for videos that kept only UTC.
  await Promise.all(
    timed.map(async (p) => {
      const at = p.facts.taken ?? utcOf(p.unit);
      if (options.only.has("times") && !p.facts.zone && at && p.facts.lat !== undefined) {
        const town = await gazetteer.nearest({ lat: p.facts.lat, lon: p.facts.lon as number });
        const z =
          town?.timeZone && (town.km ?? 0) <= REGION_KM ? offsetIn(town.timeZone, at) : undefined;
        if (z) p.facts.zone = z;
      }
      const utc = utcOf(p.unit);
      if (options.only.has("times") && !p.facts.taken && utc && p.facts.zone) {
        const local = fromUtc(utc, p.facts.zone);
        p.facts.taken = options.shiftMs === undefined ? local : shiftLocal(local, options.shiftMs);
      }
    }),
  );

  if (options.only.has("places"))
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

  for (const p of planned) {
    if (options.only.has("tags") && options.tags.length)
      Object.assign(p.facts, addTags(p.facts, options.tags));
    if (options.only.has("words")) {
      for (const k of WORD_FLAGS)
        if (options[k] !== undefined) Object.assign(p.facts, { [k]: options[k] });
    }
  }

  return finish(planned, unsure, scope, options.only.has("format"));
};

/** The gaps a unit still has, and what fills them. */
const gapsOf = (p: Planned): Gap | undefined => {
  const f = p.facts;
  const lead = p.unit.members[0] as Read;
  const missing: string[] = [];
  const fixes: string[] = [];
  if (lead.info.kind === "pdf") {
    if (!f.title) {
      missing.push("title");
      fixes.push("--title or the sheet");
    }
  } else {
    if (!f.taken) missing.push("taken");
    if (!f.zone) missing.push("zone");
    if (!f.taken || !f.zone) fixes.push("--zone, --track or the sheet");
    if (f.lat === undefined) {
      missing.push("place");
      fixes.push("--track, --place <town> or the sheet");
    } else if (!f.country) {
      missing.push("town");
      fixes.push("the sheet (no town within 250 km)");
    }
    if (!f.alt) {
      missing.push("alt");
      fixes.push("--alt or the sheet");
    }
  }
  return missing.length
    ? { file: shown(lead.info.file), facts: missing, fix: fixes.join("; ") }
    : undefined;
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
      if (problem) problems.push({ file: shown(m.info.file), problem });
      const changed = new Set<Fact>(
        [...scope].filter(
          (f) =>
            (has(p.facts, f) || (p.cleared?.has(f) === true && has(m.facts, f))) &&
            !same(m.facts[f], p.facts[f]),
        ),
      );
      if (m.info.kind === "pdf")
        for (const f of FACTS_OF.times.concat(FACTS_OF.places)) changed.delete(f);
      for (const f of changed)
        changes.push({
          file: shown(m.info.file),
          field: f,
          from: factText(m.facts, f),
          to: factText(p.facts, f),
        });
      const fixes = format ? formatFixes(m.info, OWNER) : [];
      for (const x of fixes)
        changes.push({ file: shown(m.info.file), field: x.field, from: x.from, to: x.to });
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
    writes,
  };
};

/** A file that could not be written, and exiftool's reason. */
export interface Failure {
  readonly file: string;
  readonly error: string;
}

/** Writes a plan's changes, a file at a time. */
export const writePlan = async (
  tool: ExifTool,
  plan: Plan,
  backup: boolean,
  progress: Progress,
): Promise<{ written: number; failed: Failure[] }> => {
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
        file: shown(file),
        error: (error ?? (out.trim() || err.trim())).replace(/^Error: /, ""),
      });
      return false;
    }
    return true;
  };
  /* oxlint-disable no-await-in-loop -- one file at a time, so the progress bar names it */
  for (const w of plan.writes) {
    progress.tick(shown(w.file));
    const ok = await write(w.file, w.args);
    const sideOk = w.sidecar ? await write(w.sidecar.file, w.sidecar.args) : true;
    if (ok && sideOk) written += 1;
  }
  /* oxlint-enable no-await-in-loop */
  progress.done();
  return { written, failed };
};
