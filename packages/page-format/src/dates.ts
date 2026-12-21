// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's dates: `date`, and `until` for a span, each a year (`2019`), a month (`2017-06`) or a
 * day (`2024-12-23`). YAML reads an unquoted day as a date and an unquoted year as a number; both
 * are taken back to the text they were written as.
 *
 * @module
 */

import { z } from "zod";

/** A year, a month or a day: `2019`, `2017-06`, `2024-12-23`. */
export const DAY = /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;

/** A page's date as written: YYYY, YYYY-MM or YYYY-MM-DD. */
export const daySchema = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" ? String(v) : v),
  z.string().regex(DAY, "a year, month or day, such as 2019, 2017-06 or 2024-12-23"),
);

/** How exact a date is. */
export type Precision = "year" | "month" | "day";

/** How exact a date is, by how much of it is written. */
export const precisionOf = (day: string): Precision =>
  day.length === 4 ? "year" : day.length === 7 ? "month" : "day";

/** A date's year. */
export const yearOf = (day: string): number => Number(day.slice(0, 4));

/** The first day a date covers, as YYYY-MM-DD: `2017-06` is `2017-06-01`. */
export const firstDay = (day: string): string =>
  day.length === 10 ? day : day.length === 7 ? `${day}-01` : `${day}-01-01`;

/** The last day a date covers, as YYYY-MM-DD: `2017-06` is `2017-06-30`. */
export const lastDay = (day: string): string => {
  if (day.length === 10) return day;
  if (day.length === 4) return `${day}-12-31`;
  const [y, m] = day.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${day}-${String(days).padStart(2, "0")}`;
};
