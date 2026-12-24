// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A capture time as the picture views say it: short, with a true minus in its zone.
 *
 * @module
 */

/** A clock reading as a row says it: `Dec 24 09:39`, or the reading itself if it isn't one. */
export const shortTime = (taken: string, zone?: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(taken);
  if (!m) return taken;
  const month = new Date(Date.UTC(2000, Number(m[2]) - 1, 1)).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  return `${month} ${Number(m[3])} ${m[4]}:${m[5]}${zone ? ` ${zone.replace("-", "−")}` : ""}`;
};

/** A clock reading's hours and minutes. */
const clock = (t: string): string => t.slice(11, 16);

/**
 * A time moved, as a preview says it: the clock reading, then the date only where the day changes
 * and the zone only where it does, such as `09:39 → 12:39` or `23:10 → Dec 25 02:10`.
 */
export const movedText = (
  was: { readonly taken: string; readonly zone?: string | undefined },
  now: { readonly taken: string; readonly zone?: string | undefined },
): readonly [string, string] => {
  const day = was.taken.slice(0, 10) !== now.taken.slice(0, 10);
  const zone = was.zone !== now.zone;
  const z = (v?: string): string => (zone && v ? ` ${v.replace("-", "−")}` : "");
  return [
    `${clock(was.taken)}${z(was.zone)}`,
    day ? `${shortTime(now.taken)}${z(now.zone)}` : `${clock(now.taken)}${z(now.zone)}`,
  ];
};
