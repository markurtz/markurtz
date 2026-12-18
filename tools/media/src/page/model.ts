// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small helpers the page shares: the status groups and their names, words as labels, days as
 * headings, and where the arrow keys move.
 *
 * @module
 */

import type { Group, Status } from "./api.ts";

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

/** A word as a label: its first letter capital. */
export const label = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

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
