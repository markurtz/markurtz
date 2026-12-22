// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A time zone for people: always against UTC (`UTC−03:00`, `UTC` itself), never a bare offset that
 * reads like a difference from the Mac's own zone; with the place's zone name where one is known,
 * as `America/Argentina/Ushuaia (UTC−03:00)`.
 *
 * @module
 */

import { instant, normalZone, offsetAt, offsetIn } from "../../meta/times.ts";

/** An offset against UTC, with a true minus sign; text that isn't an offset stays as it is. */
export const zoneLabel = (zone: string): string => {
  const z = normalZone(zone);
  if (!z) return zone;
  return z === "+00:00" ? "UTC" : `UTC${z.replace("-", "\u2212")}`;
};

/** A zone by its name and its offset then: `America/New_York (UTC−05:00)`. */
export const namedZone = (name: string, zone: string): string => `${name} (${zoneLabel(zone)})`;

/**
 * The line under a picture's zone: the zone in use, named when the place's zone has the same
 * offset at that moment, and the place's own when it differs, so a wrong zone shows.
 *
 * @param zone The picture's offset, `±HH:MM`.
 * @param taken Its clock reading, `YYYY-MM-DD HH:MM:SS`, if known.
 * @param name The IANA zone where it was taken, if known.
 */
export const zoneInUse = (zone: string, taken?: string, name?: string): string => {
  const z = normalZone(zone);
  if (!z) return `In use: ${zone}`;
  const at = taken ? instant(taken.replace("T", " ").slice(0, 19), z) : Number.NaN;
  const there = name ? offsetAt(name, Number.isFinite(at) ? at : Date.now()) : undefined;
  if (!name || !there) return `In use: ${zoneLabel(z)}`;
  return there === z
    ? `In use: ${namedZone(name, z)}`
    : `In use: ${zoneLabel(z)}. Where it was taken: ${namedZone(name, there)}.`;
};

/**
 * A zone typed in the Time tool as it would be used on a day: an offset against UTC, a name with
 * its offset then; nothing for text that is neither.
 */
export const zoneUsed = (typed: string, taken?: string): string | undefined => {
  if (!typed) return undefined;
  const z = normalZone(typed);
  if (z) return `Uses ${zoneLabel(z)}`;
  const then = offsetIn(typed, (taken ?? "2000-01-01 00:00:00").replace("T", " ").slice(0, 19));
  return then ? `Uses ${namedZone(typed, then)}` : undefined;
};
