// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the page works out for a write: the edits a form asks for across the pictures picked, the
 * values they share, the camera lanes of the Timeline view and the pins of the Map.
 *
 * @module
 */

import { RELEASES, TAG_GROUPS as TREE_GROUPS } from "@markurtz/media-contract/tags";
import type { FileEdit } from "../meta/edit.ts";
import type { Fact } from "../meta/facts.ts";
import type { Previewed, Stack } from "./api.ts";

/** The words a form edits, in the order it shows them. */
export const WORDS = [
  "title",
  "headline",
  "caption",
  "alt",
  "creator",
  "credit",
  "copyright",
] as const satisfies readonly Fact[];

/** The tag groups, in the order they show: the keyword tree's, then keywords outside it. */
export const TAG_GROUPS = [...TREE_GROUPS, "keywords"] as const satisfies readonly Fact[];

/** A tag group. */
export type TagGroup = (typeof TAG_GROUPS)[number];

export { RELEASES };

/** A stack's files: the picture with its RAW, sidecar and Live Photo video. */
export const filesOf = (stack: Stack): string[] => stack.files.map((f) => f.file);

/** A fact's value as text: lists joined by "; ", as a form takes them. */
export const textOf = (stack: Stack, fact: Fact): string => {
  const value = (stack.facts as unknown as Readonly<Record<string, unknown>>)[fact];
  return Array.isArray(value) ? value.join("; ") : value === undefined ? "" : String(value);
};

/** The value the stacks share, or nothing when they differ. */
export const shared = (stacks: readonly Stack[], fact: Fact): string | undefined => {
  const values = new Set(stacks.map((s) => textOf(s, fact)));
  return values.size === 1 ? [...values][0] : undefined;
};

/** The pictures, for a title: a file name, or how many. */
export const named = (stacks: readonly Stack[]): string =>
  stacks.length === 1 ? (stacks[0]?.files[0]?.name ?? "") : `${stacks.length} pictures`;

/**
 * The edits that set what a form changed on every stack: a value typed sets it, a value cleared
 * takes it out. A field left as it was (or left blank where the stacks differ) stays.
 */
export const factEdits = (
  stacks: readonly Stack[],
  before: Readonly<Partial<Record<Fact, string>>>,
  after: Readonly<Partial<Record<Fact, string>>>,
): FileEdit[] => {
  const set: Partial<Record<Fact, string>> = {};
  const clear: Fact[] = [];
  for (const [fact, value] of Object.entries(after) as [Fact, string][]) {
    const was = before[fact];
    if (value.trim() === (was ?? "").trim() || (was === undefined && !value.trim())) continue;
    if (value.trim()) set[fact] = value.trim();
    else clear.push(fact);
  }
  if (!Object.keys(set).length && !clear.length) return [];
  return stacks.map((s) => ({
    files: filesOf(s),
    ...(Object.keys(set).length ? { set } : {}),
    ...(clear.length ? { clear } : {}),
  }));
};

/** A tag as an edit names it: `what|animals|penguin`, or a bare keyword. */
export const tagPath = (group: TagGroup, tag: string): string =>
  group === "keywords" ? tag : `${group}|${tag}`;

/** The edits that add and take off tags on every stack. */
export const tagChanges = (
  stacks: readonly Stack[],
  add: readonly string[],
  remove: readonly string[],
): FileEdit[] =>
  add.length || remove.length
    ? stacks.map((s) => ({
        files: filesOf(s),
        ...(add.length ? { add } : {}),
        ...(remove.length ? { remove } : {}),
      }))
    : [];

/** Each tag of a group on the stacks, with how many of them have it. */
export const tagsOn = (stacks: readonly Stack[], group: TagGroup): [string, number][] => {
  const counts = new Map<string, number>();
  for (const s of stacks) for (const t of s.facts[group]) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].toSorted(([a], [b]) => a.localeCompare(b));
};

/** A shift as the fixer takes it: `+1h02m`, `-30m`, `+45s`; nothing under a second. */
export const shiftText = (ms: number): string | undefined => {
  const secs = Math.round(Math.abs(ms) / 1000);
  if (!secs) return undefined;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const parts = [
    h ? `${h}h` : "",
    m ? `${h ? String(m).padStart(2, "0") : m}m` : "",
    s ? `${s}s` : "",
  ];
  return `${ms < 0 ? "-" : "+"}${parts.join("")}`;
};

/**
 * The edits that shift pictures' times by so long, each keeping its zone and fraction of a
 * second: a shift alone, with no guesses beside it. Each picture has a time, as a lane's do.
 */
export const shiftEdits = (stacks: readonly Stack[], ms: number): FileEdit[] =>
  stacks.map((s) => {
    const moved = new Date((clockOf(s) as number) + Math.round(ms / 1000) * 1000).toISOString();
    const taken = `${moved.slice(0, 10)} ${moved.slice(11, 19)}${(s.facts.taken as string).slice(19)}`;
    return { files: filesOf(s), set: { taken } };
  });

/** A stack's capture time in ms, read as if it were UTC (lanes only compare clocks). */
export const clockOf = (stack: Stack): number | undefined => {
  const taken = stack.facts.taken?.replace(" ", "T").slice(0, 19);
  if (!taken) return undefined;
  const ms = Date.parse(`${taken}Z`);
  return Number.isNaN(ms) ? undefined : ms;
};

/** The Timeline view's lanes: one per camera, with its stacks that have a time, in time order. */
export const lanesOf = (stacks: readonly Stack[]): { camera: string; stacks: Stack[] }[] => {
  const lanes = new Map<string, Stack[]>();
  for (const s of stacks) {
    if (clockOf(s) === undefined) continue;
    const camera = s.camera ?? "Unknown camera";
    lanes.set(camera, [...(lanes.get(camera) ?? []), s]);
  }
  return [...lanes]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([camera, own]) => ({
      camera,
      stacks: own.toSorted((a, b) => (clockOf(a) as number) - (clockOf(b) as number)),
    }));
};

/** The places a fixer's preview guesses, each with why: for the map's dashed pins. */
export const guessedPlaces = (
  preview: Previewed | undefined,
): { file: string; lat: number; lon: number; reason: string }[] => {
  if (!preview?.choose) return [];
  const at = new Map<string, { lat?: number; lon?: number }>();
  for (const c of preview.changes)
    if (c.field === "lat" || c.field === "lon")
      at.set(c.file, { ...at.get(c.file), [c.field]: Number(c.to) });
  return [...at].flatMap(([file, p]) =>
    p.lat === undefined || p.lon === undefined
      ? []
      : [
          {
            file,
            lat: p.lat,
            lon: p.lon,
            reason: preview.guesses.find((g) => g.file === file)?.reason ?? "guessed",
          },
        ],
  );
};

/** A pin on the map: a stack with a place. */
export interface Pin {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  /** Where a guessed place came from; nothing for a place the file has. */
  readonly guess?: string;
}

/** The map's pins: the stacks with a place, and the places a preview guessed. */
export const pinsOf = (
  stacks: readonly Stack[],
  guesses: readonly {
    readonly file: string;
    readonly lat: number;
    readonly lon: number;
    readonly reason: string;
  }[] = [],
): Pin[] => {
  const pins: Pin[] = [];
  for (const s of stacks) {
    const guess = guesses.find((g) => s.files.some((f) => f.file === g.file));
    if (guess) pins.push({ id: s.id, lat: guess.lat, lon: guess.lon, guess: guess.reason });
    else if (s.facts.lat !== undefined && s.facts.lon !== undefined)
      pins.push({ id: s.id, lat: s.facts.lat, lon: s.facts.lon });
  }
  return pins;
};
