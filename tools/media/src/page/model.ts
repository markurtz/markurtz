// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small helpers the page shares: words as labels, days as headings, and folders' last names.
 *
 * @module
 */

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
