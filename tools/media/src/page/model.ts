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

/** A folder's last name. */
export const lastName = (path: string): string => path.slice(path.lastIndexOf("/") + 1) || path;
