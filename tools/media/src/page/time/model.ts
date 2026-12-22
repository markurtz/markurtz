// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Time tool's sums: what a picture's time and zone become when set exactly, shifted, given a
 * zone (keeping the moment, or keeping the clock reading), given its place's zone, or lined up
 * with the phone from one pair of pictures of the same moment. Each works on the pictures as they
 * will be (the changes collected laid over them), and gives a before and an after for each.
 *
 * @module
 */

import { parseStamp } from "../../meta/times.ts";
import { zoneLabel } from "../shared/zone.ts";
import {
  instant,
  localAt,
  parseShift,
  shiftLocal,
  shiftText,
  wallMs,
  wallText,
  zoneAt,
  zoneFor,
} from "../../meta/times.ts";
import type { Change, Picture } from "../api.ts";
import type { Laid } from "../places/model.ts";
import { keyOfPicture, textOfFact } from "../places/model.ts";
import { nameOf, refOf } from "../store/media.ts";

export { parseShift, shiftText, zoneFor };

/** A time and its zone. */
export interface When {
  readonly taken?: string | undefined;
  readonly zone?: string | undefined;
}

/** What one picture's time becomes. */
export interface Moved {
  readonly picture: Picture;
  readonly before: When;
  readonly after: When;
}

/** Whether to keep the moment (the clock reading moves) or the clock reading (the moment moves). */
export type Keep = "moment" | "clock";

/** What the Time tool is asked. */
export type TimeOp =
  | { readonly kind: "exact"; readonly taken: string }
  | { readonly kind: "shift"; readonly ms: number }
  | { readonly kind: "zone"; readonly zone: string; readonly keep: Keep }
  /** Each picture's zone from its place, by picture id; a picture with none is left. */
  /** Each picture's place's zone, by its name (or its offset where no name is known). */
  | { readonly kind: "place"; readonly zones: ReadonlyMap<string, string>; readonly keep: Keep }
  /** The shift that lines a camera up with the phone, for every picture by that camera. */
  | { readonly kind: "pair"; readonly ms: number };

/** A local time a person typed: `2024-12-24 10:00` or with seconds, `T` or a space. */
export const parseLocal = (text: string): string | undefined => {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!m) return undefined;
  const local = `${m[1]} ${m[2]}:${m[3]}:${m[4] ?? "00"}`;
  // A date that doesn't exist (the 31st of June) comes back as another day.
  return wallText(wallMs(local), false) === local ? local : undefined;
};

/** A picture's moment in ms: its clock reading in its zone, or the reading alone as if UTC. */
export const momentOf = (when: When): number | undefined => {
  if (!when.taken) return undefined;
  const ms = when.zone ? instant(when.taken, when.zone) : wallMs(when.taken);
  return Number.isFinite(ms) ? ms : undefined;
};

/** A clock reading for people: `24 Dec 10:00:00`, with its zone when known. */
export const whenText = (when: When): string => {
  if (!when.taken) return "no time";
  const ms = wallMs(when.taken.slice(0, 19));
  const d = new Date(ms);
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const year = d.getUTCFullYear();
  return `${day} ${year} ${when.taken.slice(11, 19)}${when.zone ? ` ${zoneLabel(when.zone)}` : ""}`;
};

/**
 * Whether a picture's zone can change: not a client gallery photo only the cloud has, as its
 * gallery keeps the clock reading alone.
 */
export const keepsZone = (picture: Picture): boolean =>
  !(picture.where === "cloud" && picture.cloud?.ref.album.startsWith("studio/clients/") === true);

/**
 * What a time becomes, one picture at a time; pictures with no time stay as they are, and so do
 * pictures that keep no zone when the zone is what changes.
 */
export const moveTimes = (pictures: readonly Laid[], op: TimeOp): Moved[] => {
  const zoned = op.kind === "zone" || op.kind === "place";
  const timed = pictures.filter((p) => p.taken && (!zoned || keepsZone(p.picture)));
  /** How far an exact time moves the earliest picture: the rest move with it. */
  const first = timed.toSorted((a, b) => wallMs(a.taken as string) - wallMs(b.taken as string))[0];
  const delta =
    op.kind === "exact" && first
      ? wallMs(op.taken) - wallMs((first.taken as string).slice(0, 19))
      : 0;
  return timed.flatMap((p): Moved[] => {
    const taken = p.taken as string;
    const before = { taken, zone: p.zone };
    const keepMoment = (zone: string, keep: Keep): When =>
      keep === "moment" && p.zone
        ? { taken: localAt(instant(taken, p.zone), zone, taken.includes(".")), zone }
        : { taken, zone };
    // A zone's name gives the offset it kept at the picture's moment: keeping the moment, that
    // moment is known, so the offset is read at it (in the hour a fall-back repeats, the wall time
    // alone has two); keeping the clock, at the clock reading.
    const zoneThen = (value: string, keep: Keep): When | undefined => {
      const guess = zoneFor(value, taken.slice(0, 19));
      if (!guess) return undefined;
      const zone =
        keep === "moment" && p.zone ? (zoneAt(value, instant(taken, p.zone)) ?? guess) : guess;
      return keepMoment(zone, keep);
    };
    let after: When;
    if (op.kind === "exact") after = { taken: shiftLocal(taken, delta), zone: p.zone };
    else if (op.kind === "shift" || op.kind === "pair")
      after = { taken: shiftLocal(taken, op.ms), zone: p.zone };
    else {
      const value = op.kind === "zone" ? op.zone : op.zones.get(p.picture.id);
      const then = value === undefined ? undefined : zoneThen(value, op.keep);
      if (!then) return [];
      after = then;
    }
    // A picture the move leaves as it was makes no change.
    if (after.taken === before.taken && after.zone === before.zone) return [];
    return [{ picture: p.picture, before, after }];
  });
};

/**
 * The shift that puts a camera's picture at the phone's picture's moment. With a zone on each, by
 * their moments; with one missing, by their clock readings: a camera with no zone keeps the time
 * where it is, so it must read what the phone read, not the phone's time in UTC.
 */
export const pairShift = (camera: When, phone: When): number | undefined => {
  const zoned = camera.zone !== undefined && phone.zone !== undefined;
  const a = zoned ? momentOf(camera) : momentOf({ taken: camera.taken });
  const b = zoned ? momentOf(phone) : momentOf({ taken: phone.taken });
  return a === undefined || b === undefined ? undefined : Math.round((b - a) / 1000) * 1000;
};

/** The words for a time change's title. */
export const opText = (op: TimeOp): string => {
  if (op.kind === "exact") return `Time set to ${op.taken}`;
  if (op.kind === "shift") return `Time ${shiftText(op.ms)}`;
  if (op.kind === "pair") return `Lined up with the phone, ${shiftText(op.ms)}`;
  const keep = op.keep === "moment" ? "keeping the moment" : "keeping the clock";
  return op.kind === "zone" ? `Zone ${zoneLabel(op.zone)}, ${keep}` : `Zone from place, ${keep}`;
};

/**
 * The changes a time move makes: one a picture, as each picture's time moves to its own value,
 * so each can be dropped alone. A second move of the same picture replaces its first, so each
 * holds the whole of where the picture's time and zone end up, set against the files: a zone set
 * and then a shift both stay. One that ends where the files are sets nothing (to drop).
 */
export const timeChanges = (moved: readonly Moved[], op: TimeOp): Change[] => {
  const title = opText(op);
  return moved.map((m) => {
    const set: Record<string, string> = {};
    const file = m.picture.facts;
    const fileTaken = file.taken && (parseStamp(file.taken)?.local ?? file.taken);
    if (m.after.taken && m.after.taken !== fileTaken) set["taken"] = m.after.taken;
    if (m.after.zone && m.after.zone !== file.zone) set["zone"] = m.after.zone;
    return {
      id: `time:${keyOfPicture(m.picture)}`,
      title: `${title}: ${nameOf(m.picture)}`,
      set,
      add: [],
      remove: [],
      targets: [
        {
          ref: refOf(m.picture),
          was: Object.fromEntries(Object.keys(set).map((f) => [f, textOfFact(m.picture, f)])),
        },
      ],
      source: "edit" as const,
    };
  });
};

/** The camera a picture came from, for lining cameras up: its serial or make and model. */
export const cameraOf = (p: Picture): string => p.stack?.camera ?? "Unknown camera";
