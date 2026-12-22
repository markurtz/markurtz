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

/** A month's short name, by its number from 1. */
const month = (m: number, style: "short" | "long" = "short"): string =>
  new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString("en-US", { month: style, timeZone: "UTC" });

/**
 * A page's dates as it shows them: a year ("2019"), a month ("June 2017"), a day ("May 4, 2018"),
 * or a span from `date` to `until`, with what the two share said once: "Dec 20–22, 2024",
 * "Aug 31–Sep 7, 2026", "Dec 23, 2024–Jan 3, 2025".
 *
 * @param date A year, month or day: `2019`, `2017-06`, `2024-12-23`.
 * @param until The span's end, written the same way.
 */
export const spanText = (date: string, until?: string): string => {
  const [y, m, d] = date.split("-").map(Number) as [number, number?, number?];
  const one = (yy: number, mm?: number, dd?: number, style: "short" | "long" = "short"): string =>
    mm === undefined
      ? String(yy)
      : dd === undefined
        ? `${month(mm, style)} ${yy}`
        : `${month(mm)} ${dd}, ${yy}`;
  if (until === undefined || until === date) return one(y, m, d, "long");
  const [y2, m2, d2] = until.split("-").map(Number) as [number, number?, number?];
  if (y !== y2 || m === undefined || m2 === undefined) return `${one(y, m, d)}–${one(y2, m2, d2)}`;
  if (d === undefined || d2 === undefined)
    return m === m2 ? `${month(m)} ${y}` : `${month(m)}–${month(m2)} ${y}`;
  return m === m2 ? `${month(m)} ${d}–${d2}, ${y}` : `${month(m)} ${d}–${month(m2)} ${d2}, ${y}`;
};
