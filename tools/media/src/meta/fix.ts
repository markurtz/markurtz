// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Fixing the facts inside files, in place: times, places, tags, words and format. It never takes
 * a destination, never goes online and never uploads. Run with `dryRun` first, it returns the
 * field-by-field changes, the guesses with their reasons, the gaps left and any conflicts.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import type { ExifTool } from "../shared/exiftool.ts";
import { confirmed, InputError, type Job } from "../shared/job.ts";
import { existing, withExifTool } from "../shared/run.ts";
import {
  type ClockPair,
  type Failure,
  FIX_KINDS,
  type FixKind,
  type FixOptions,
  type Plan,
  planFix,
  readFiles,
  WORD_FACTS,
  writePlan,
} from "./engine.ts";
import { parseRelease, RELEASES } from "./facts.ts";
import { gather } from "./files.ts";
import { Gazetteer, type Near, NEAR_DEFAULT } from "./places.ts";
import { parseTags } from "./tags.ts";
import { joinTracks, readTrack, type Track } from "./timeline.ts";
import { normalZone, offsetIn, parseShift } from "./times.ts";

/** What a fix is asked to do: each part optional. */
export interface FixInput {
  /** Only these kinds of fix; every kind otherwise. */
  readonly only?: readonly FixKind[];
  /** GPX files and Google Maps Timeline exports to place files and check clocks by. */
  readonly tracks?: readonly string[];
  /** Move every capture time by this much: `+1h02m`, `-30m`, `+01:02`. */
  readonly shift?: string;
  /** The zone for files with none: `-03:00` or `America/Argentina/Ushuaia`. */
  readonly zone?: string;
  /** Place files nothing else places at this town's center: `Ushuaia` or `Paris,FR`. */
  readonly place?: string;
  /** How close a neighbor must be to lend its place. */
  readonly near?: Partial<Near>;
  /** Pairs of photos of one moment that set each camera's clock by the phone's. */
  readonly pairs?: readonly ClockPair[];
  /** Change a zone the place contradicts too, keeping the instant. */
  readonly rezone?: boolean;
  /** Tags to add to every file: `what|animals|penguin`, `scene|antarctica`, or a keyword. */
  readonly tags?: readonly string[];
  readonly title?: string;
  readonly headline?: string;
  readonly caption?: string;
  readonly alt?: string;
  readonly creator?: string;
  readonly credit?: string;
  readonly copyright?: string;
  /** A model release, as Lightroom or a sheet writes it: unlimited, limited, none or not needed. */
  readonly release?: string;
}

/** Reads the tracks a fix names, as one. */
export const readTracks = (files: readonly string[]): Track =>
  joinTracks(
    files.map((file) => {
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        throw new InputError(`can't read the track ${file}`);
      }
      try {
        return readTrack(text, file);
      } catch (error) {
        throw new InputError((error as Error).message);
      }
    }),
  );

/**
 * A fix's options from what it was asked, checked, with the town it names looked up.
 *
 * @throws InputError for a part that isn't what it should be.
 */
export const fixOptions = async (input: FixInput, gazetteer: Gazetteer): Promise<FixOptions> => {
  const kinds = input.only ?? FIX_KINDS;
  const bad = kinds.find((k) => !FIX_KINDS.includes(k));
  if (bad) throw new InputError(`the kinds of fix are ${FIX_KINDS.join(", ")}, not "${bad}"`);
  const shiftMs = input.shift === undefined ? undefined : parseShift(input.shift);
  if (input.shift !== undefined && shiftMs === undefined)
    throw new InputError(`a shift is a time such as +1h02m or -30m, not "${input.shift}"`);
  const { zone, release } = input;
  if (zone !== undefined && !normalZone(zone) && !offsetIn(zone, "2000-01-01 00:00:00"))
    throw new InputError(
      `a zone is -03:00 or a zone name such as America/Argentina/Ushuaia, not "${zone}"`,
    );
  const released = release === undefined ? undefined : parseRelease(release);
  if (release !== undefined && !released)
    throw new InputError(`a model release is ${RELEASES.join(", ")}, not "${release}"`);
  const near = { ...NEAR_DEFAULT, ...input.near };
  if (!(near.ms > 0 && near.meters > 0 && near.files > 0))
    throw new InputError("a neighbor's time, distance and file numbers must each be above 0");
  let tags: FixOptions["tags"];
  try {
    tags = parseTags(input.tags ?? []);
  } catch (error) {
    throw new InputError((error as Error).message);
  }
  let place: FixOptions["place"];
  if (input.place !== undefined) {
    const town = await gazetteer.named(input.place);
    if (!town?.at)
      throw new InputError(
        `no town named "${input.place}" in exiftool's list of towns: try "Town,CC" with its country code`,
      );
    place = {
      name: town.town ?? input.place,
      lat: town.at.lat,
      lon: town.at.lon,
      ...(town.town ? { town: town.town } : {}),
      ...(town.state ? { state: town.state } : {}),
      ...(town.country ? { country: town.country } : {}),
      ...(town.countryCode ? { countryCode: town.countryCode } : {}),
    };
  }
  return {
    only: new Set(kinds),
    track: input.tracks?.length ? readTracks(input.tracks) : { points: [], zones: [] },
    near,
    tags,
    ...(shiftMs === undefined ? {} : { shiftMs }),
    ...(zone === undefined ? {} : { zone }),
    ...(place ? { place } : {}),
    ...(input.pairs?.length ? { pairs: input.pairs } : {}),
    ...(input.rezone ? { rezone: true } : {}),
    ...Object.fromEntries(
      WORD_FACTS.flatMap((k) => (k === "release" || input[k] === undefined ? [] : [[k, input[k]]])),
    ),
    ...(released ? { release: released } : {}),
  };
};

/** What a fix did, or with `dryRun` would do. */
export interface FixResult {
  /** How many files it was given. */
  readonly files: number;
  readonly items: number;
  readonly paired: number;
  readonly dryRun: boolean;
  readonly written: number;
  readonly changes: Plan["changes"];
  readonly guesses: Plan["guesses"];
  readonly gaps: Plan["gaps"];
  readonly problems: Plan["problems"];
  readonly conflicts: Plan["conflicts"];
  readonly rounds: number;
  readonly unsure: readonly string[];
  /** Files it doesn't read. */
  readonly skipped: readonly string[];
  readonly failed: readonly Failure[];
  /** Every change, as `job.confirm` takes it back to write exactly what was previewed. */
  readonly confirm: readonly string[];
}

/** A plan's changes as a fix's confirmation lists them. */
export const confirmOf = (changes: Plan["changes"]): string[] =>
  changes.map((c) => `${c.file}\u0000${c.field}\u0000${c.from}\u0000${c.to}`);

/** A plan's result, once written (or not). */
export const resultOf = (
  plan: Plan,
  extra: {
    files: number;
    skipped: readonly string[];
    dryRun: boolean;
    failed: readonly Failure[];
    written: number;
  },
): FixResult => ({
  files: extra.files,
  items: plan.planned.length,
  paired: plan.planned.filter((p) => p.unit.members.length > 1).length,
  dryRun: extra.dryRun,
  written: extra.written,
  changes: plan.changes,
  guesses: plan.guesses,
  gaps: plan.gaps,
  problems: plan.problems,
  conflicts: plan.conflicts,
  rounds: plan.rounds,
  unsure: plan.unsure,
  skipped: extra.skipped,
  failed: extra.failed,
  confirm: confirmOf(plan.changes),
});

/** Fixes files already gathered, with one exiftool. */
export const fixWith = async (
  tool: ExifTool,
  files: readonly string[],
  input: FixInput,
  job: Job & { readonly backup?: boolean },
): Promise<FixResult> => {
  const gazetteer = new Gazetteer(tool);
  const options = await fixOptions(input, gazetteer);
  const { reads, skipped } = await readFiles(tool, files);
  const plan = await planFix(reads, options, gazetteer);
  const dryRun = job.dryRun === true;
  confirmed(job, confirmOf(plan.changes));
  const { written, failed } = dryRun
    ? { written: 0, failed: [] }
    : await writePlan(tool, plan, job.backup === true, job);
  return resultOf(plan, { files: files.length, skipped, dryRun, failed, written });
};

/**
 * Fixes the facts inside files and folders, in place. An originals (RAW) folder and its exports
 * folder given together get the same facts: matched by name, then by capture time and camera.
 *
 * @param paths Files and folders.
 * @param job With `backup`, an untouched copy is kept beside each changed file; with `confirm`, the
 *   preview's `confirm`, it writes only if the changes are still the ones previewed.
 */
export const fixFiles = async (
  paths: readonly string[],
  input: FixInput,
  job: Job & { readonly backup?: boolean } = {},
): Promise<FixResult> => {
  const files = gather(existing(paths));
  return withExifTool((tool) => fixWith(tool, files, input, job));
};
