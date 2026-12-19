// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Dates as pages show them, for the build and the browser alike: this module imports nothing.
 *
 * @module
 */

/** A date's calendar day, as written, such as "2026-06-14" (or a time on it) as "Jun 14, 2026". */
export const shortDay = (date: string): string =>
  new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
