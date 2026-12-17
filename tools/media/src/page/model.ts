// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the page works out from a folder: the stacks a filter leaves, grouped by day, and each
 * stack's badge.
 *
 * @module
 */

import type { Group, Stack, Standing, Status } from "./api.ts";

/** The groups, most urgent first, and their names. */
export const GROUPS: readonly {
  readonly group: Group;
  readonly name: string;
  readonly statuses: readonly Status[];
}[] = [
  { group: "out", name: "Out of sync", statuses: ["changed", "deselected", "missing"] },
  { group: "local", name: "Local", statuses: ["not selected", "blocked", "ready"] },
  { group: "online", name: "Online", statuses: ["public", "client", "draft"] },
];

/** A status's group. */
export const groupOf = (status: Status): Group =>
  (GROUPS.find((g) => g.statuses.includes(status)) as (typeof GROUPS)[number]).group;

/** The standing a stack's badge shows: its most urgent. */
export const badgeOf = (stack: Stack): Standing | undefined =>
  stack.standings.toSorted(
    (a, b) =>
      GROUPS.findIndex((g) => g.group === groupOf(a.status)) -
      GROUPS.findIndex((g) => g.group === groupOf(b.status)),
  )[0];

/** A word as a label: its first letter capital. */
export const label = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** What the grid shows: search words, a group or status, and an item. */
export interface Filter {
  readonly words: string;
  /** A group, or a status, or empty for all. */
  readonly status: string;
  /** An item's page path, or empty for all. */
  readonly item: string;
  /** Only pictures with no alt text. */
  readonly noAlt?: boolean;
}

/** The words a stack is found by. */
const wordsOf = (s: Stack): string =>
  [
    ...s.files.map((f) => f.name),
    s.facts.title,
    s.facts.headline,
    s.facts.caption,
    s.facts.alt,
    s.facts.town,
    s.facts.state,
    s.facts.country,
    ...s.facts.who,
    ...s.facts.what,
    ...s.facts.scene,
    ...s.facts.keywords,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();

/** The stacks a filter leaves. */
export const filtered = (stacks: readonly Stack[], filter: Filter): Stack[] => {
  const words = filter.words.toLowerCase().split(/\s+/).filter(Boolean);
  return stacks.filter((s) => {
    const standings = filter.item ? s.standings.filter((x) => x.to === filter.item) : s.standings;
    if (filter.item && !standings.length) return false;
    if (filter.noAlt && s.facts.alt) return false;
    if (
      filter.status &&
      !standings.some((x) => x.status === filter.status || groupOf(x.status) === filter.status)
    )
      return false;
    const text = wordsOf(s);
    return words.every((w) => text.includes(w));
  });
};

/** Stacks by day, in time order; stacks with no time last. */
export const byDay = (stacks: readonly Stack[]): { day: string; stacks: Stack[] }[] => {
  const days = new Map<string, Stack[]>();
  for (const s of stacks) days.set(s.day ?? "", [...(days.get(s.day ?? "") ?? []), s]);
  return [...days].map(([day, own]) => ({ day, stacks: own }));
};

/** A day as a heading, such as "Sat, Dec 28, 2024"; "No time" for none. */
export const dayText = (day: string): string =>
  day
    ? new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "No time";

/** The grid's rows of stack ids: each day's stacks, so many to a row. */
export const rowsOf = (days: readonly { stacks: readonly Stack[] }[], across: number): string[][] =>
  days.flatMap(({ stacks }) =>
    Array.from({ length: Math.ceil(stacks.length / across) }, (_, i) =>
      stacks.slice(i * across, (i + 1) * across).map((s) => s.id),
    ),
  );

/** The arrow keys. */
export type Arrow = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * Where an arrow key moves from a stack: left and right through the stacks in order, up and down
 * a row (within the grid's rows, which each day starts afresh), staying in the column it can.
 * With nothing focused, the first stack.
 */
export const moved = (
  rows: readonly (readonly string[])[],
  from: string | undefined,
  key: Arrow,
): string | undefined => {
  const r = rows.findIndex((row) => from !== undefined && row.includes(from));
  if (r === -1) return rows[0]?.[0];
  const c = (rows[r] as readonly string[]).indexOf(from as string);
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const flat = rows.flat();
    const at = flat.indexOf(from as string) + (key === "ArrowLeft" ? -1 : 1);
    return flat[Math.max(0, Math.min(flat.length - 1, at))];
  }
  const row = rows[
    Math.max(0, Math.min(rows.length - 1, r + (key === "ArrowUp" ? -1 : 1)))
  ] as readonly string[];
  return row[Math.min(c, row.length - 1)];
};

/** A folder's last name. */
export const lastName = (path: string): string => path.slice(path.lastIndexOf("/") + 1) || path;
