// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's dates: `date`, and `until` for a span, each a year (`2019`), a month (`2017-06`) or a
 * day (`2024-12-23`). YAML reads an unquoted day as a date and an unquoted year as a number; both
 * are taken back to the text they were written as (schema.ts's daySchema). No schema lives here,
 * so compose() stays free of zod in the browser.
 *
 * @module
 */

import { HM, realDay, SS, YMD } from "@markurtz/media-contract/time";

export { realDay };

/** A year, a month or a day: `2019`, `2017-06`, `2024-12-23`. */
export const DAY = /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;

/** One day: `2025-06-20`. */
export const ONE_DAY = new RegExp(`^${YMD}$`);

/** A day, or a month when the day isn't known: `2025-06-20`, `2025-06`. */
export const DAY_OR_MONTH = /^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/;

/** A local time without an offset, to the minute or second: `2024-12-28T09:25`. */
export const LOCAL_TIME = new RegExp(`^${YMD}T${HM}(?::${SS})?$`);

/** A capture time as local wall time, `YYYY-MM-DDTHH:MM:SS`, its offset dropped. */
export const wallTime = (taken: string): string => {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?/.exec(taken);
  return m ? `${m[1]}${m[2] ?? ":00"}` : taken;
};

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

/** A value a list sorts by, as text: a day, a year or nothing (a Date that holds no time too). */
const sortText = (v: unknown): string => {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return v === undefined || v === null ? "" : String(v);
};

/**
 * The site's order for a list of entries, which no file sets by hand: pinned first, then newest
 * first by date, then the later end (one still going first), then the higher priority, then by
 * title (or id).
 */
export const siteOrder = (
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
): number =>
  Number(b["pin"] === true) - Number(a["pin"] === true) ||
  sortText(b["date"]).localeCompare(sortText(a["date"])) ||
  (sortText(b["until"]) || "9999").localeCompare(sortText(a["until"]) || "9999") ||
  Number(b["priority"] ?? 0) - Number(a["priority"] ?? 0) ||
  sortText(a["title"] ?? a["id"]).localeCompare(sortText(b["title"] ?? b["id"]));
