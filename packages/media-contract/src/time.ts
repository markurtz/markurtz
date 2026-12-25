// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Days and clock times as the records and the pages write them: the pattern each part is held to,
 * and whether a written day is one the calendar has. One place, so a record's capture time and a
 * page's dates refuse the same impossible values.
 *
 * @module
 */

/** A day's pattern source: a year, a month 01 to 12 and a day 01 to 31. */
export const YMD = String.raw`\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])`;

/** A clock time's pattern source to the minute: an hour 00 to 23 and a minute 00 to 59. */
export const HM = String.raw`(?:[01]\d|2[0-3]):[0-5]\d`;

/** A clock time's seconds, as a pattern source: 00 to 59. */
export const SS = String.raw`[0-5]\d`;

/**
 * Whether a written date or time names a day the calendar has: `2023-02-30` does not, though it
 * has the shape of one. A year or a month alone always does.
 */
export const realDay = (value: string): boolean => {
  if (value.length < 10) return true;
  const [y, m, d] = value.slice(0, 10).split("-").map(Number) as [number, number, number];
  const day = new Date(0);
  // setUTCFullYear takes the year as written; Date.UTC would read 0050 as 1950.
  day.setUTCFullYear(y, m - 1, d);
  return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
};
