// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Fill places and Fill in: what the fixer would set on some pictures, worked out against the
 * whole album (so a neighbor outside the pictures asked can still lend its place), and given back
 * a picture at a time as suggestions, each with its reasons. Nothing is written here: the page
 * collects the suggestions it keeps as changes, and the one review writes them.
 *
 * The fixer tries, in order: GPS in the file, the Timeline file at the picture's time, the same
 * camera's neighbors by file number, then neighbors by time; Fill in also works out zones and
 * times, in rounds until nothing changes.
 *
 * @module
 */

import type { ExifTool } from "../../shared/exiftool.ts";
import type { Job } from "../../shared/job.ts";
import { type FixKind, type FixOptions, planFix, readFiles } from "../../meta/engine.ts";
import { type Gazetteer, NEAR_DEFAULT } from "../../meta/places.ts";
import type { Facts, Read } from "../../meta/facts.ts";
import type { Track } from "../../meta/timeline.ts";

/** The facts a place or a time is, as one. */
export const PLACE_FACTS = [
  "lat",
  "lon",
  "location",
  "town",
  "state",
  "country",
  "countryCode",
] as const;
export const TIME_FACTS = ["taken", "zone"] as const;

/** The missing facts each fill looks for, as the fixer names its gaps. */
const GAP_FACTS: Readonly<Record<FillKind, readonly string[]>> = {
  places: ["place", "town"],
  all: ["place", "town", "taken", "zone"],
};

/** What to fill: places only, or places, zones and times. */
export type FillKind = "places" | "all";

/** Place and time facts set by hand but not written yet, for a file: "" clears one. */
export interface Known {
  readonly file: string;
  readonly set: Readonly<Record<string, string>>;
}

/** The reads with what was set by hand laid over them, so a fill lends those values too. */
const knownOver = (reads: readonly Read[], known: readonly Known[]): Read[] => {
  const by = new Map(known.map((k) => [k.file, k.set]));
  return reads.map((r) => {
    const set = by.get(r.info.file);
    if (!set) return r;
    const facts: Facts = { ...r.facts };
    const own = facts as unknown as Record<string, unknown>;
    for (const [fact, value] of Object.entries(set)) {
      if (!(PLACE_FACTS as readonly string[]).includes(fact) && fact !== "taken" && fact !== "zone")
        continue;
      if (value === "") delete own[fact];
      else own[fact] = fact === "lat" || fact === "lon" ? Number(value) : value;
    }
    return { ...r, facts };
  });
};

/** One picture's suggestion: the facts to set, what they were, and why. */
export interface Suggestion {
  /** The picture, by its place in the list asked. */
  readonly target: number;
  readonly set: Readonly<Record<string, string>>;
  readonly was: Readonly<Record<string, string>>;
  readonly reasons: readonly string[];
  /** Each reason with the facts it is for, and whether its source is sure rather than a guess. */
  readonly notes: readonly Note[];
}

/** Why some facts of a suggestion are what they are. */
export interface Note {
  readonly reason: string;
  readonly facts: readonly string[];
  readonly sure?: true;
}

/** What a fill found. */
export interface Filled {
  readonly suggestions: readonly Suggestion[];
  /** Pictures left with no place (or no time), by their place in the list asked. */
  readonly gaps: readonly number[];
  /** Pictures whose facts the rounds couldn't settle. */
  readonly conflicts: readonly number[];
  readonly rounds: number;
}

/**
 * Works out the suggestions for some pictures.
 *
 * @param targets Each picture's files, its leading file first.
 * @param context The album's other files, read only for what they lend.
 * @param known Place and time facts set by hand on some files and not written yet: taken as theirs.
 */
export const fill = async (
  tool: ExifTool,
  gazetteer: Gazetteer,
  input: {
    readonly kind: FillKind;
    readonly targets: readonly (readonly string[])[];
    readonly context: readonly string[];
    readonly track: Track;
    readonly known?: readonly Known[];
  },
  job: Job = {},
): Promise<Filled> => {
  const options: FixOptions = {
    only: new Set<FixKind>(input.kind === "places" ? ["places"] : ["times", "places"]),
    track: input.track,
    near: NEAR_DEFAULT,
  };
  const files = [...new Set([...input.targets.flat(), ...input.context])].toSorted();
  const { reads } = await readFiles(tool, files, job);
  const plan = await planFix(knownOver(reads, input.known ?? []), options, gazetteer);
  const owner = new Map<string, number>();
  input.targets.forEach((t, i) => {
    for (const f of t) owner.set(f, i);
  });
  const wanted: readonly string[] =
    input.kind === "places" ? PLACE_FACTS : [...PLACE_FACTS, ...TIME_FACTS];
  const changed = new Set(plan.changes.map((c) => `${c.file}\u0000${c.field}`));
  const byTarget = new Map<number, { set: Record<string, string>; was: Record<string, string> }>();
  for (const c of plan.changes) {
    const i = owner.get(c.file);
    if (i === undefined || !wanted.includes(c.field)) continue;
    const own = byTarget.get(i) ?? { set: {}, was: {} };
    // The leading file's value wins: it comes first in the picture's files.
    const lead = input.targets[i]?.find((f) => changed.has(`${f}\u0000${c.field}`));
    if (c.file === lead) {
      own.set[c.field] = c.to;
      own.was[c.field] = c.from;
    }
    byTarget.set(i, own);
  }
  const reasons = (i: number): string[] => [
    ...new Set(plan.guesses.filter((g) => owner.get(g.file) === i).map((g) => g.reason)),
  ];
  const notes = (i: number): Note[] => {
    const seen = new Map<string, Note>();
    for (const g of plan.guesses) {
      if (owner.get(g.file) !== i || seen.has(g.reason)) continue;
      seen.set(g.reason, { reason: g.reason, facts: g.facts, ...(g.sure ? { sure: true } : {}) });
    }
    return [...seen.values()];
  };
  const indexes = (list: readonly { readonly file: string }[]): number[] =>
    [
      ...new Set(list.flatMap((x) => (owner.has(x.file) ? [owner.get(x.file) as number] : []))),
    ].toSorted((a, b) => a - b);
  return {
    suggestions: [...byTarget]
      .filter(([, s]) => Object.keys(s.set).length)
      .toSorted(([a], [b]) => a - b)
      .map(([target, s]) => ({
        target,
        set: s.set,
        was: s.was,
        reasons: reasons(target),
        notes: notes(target),
      })),
    // Only what this fill looks for: a place (or its town), and for Fill in a time and zone.
    gaps: indexes(plan.gaps.filter((g) => g.facts.some((f) => GAP_FACTS[input.kind].includes(f)))),
    conflicts: indexes(plan.conflicts),
    rounds: plan.rounds,
  };
};
