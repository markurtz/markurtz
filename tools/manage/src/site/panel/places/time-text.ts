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
