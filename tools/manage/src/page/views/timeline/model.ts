// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The timeline's layout: the pictures as moments down the page (a new moment after a long gap),
 * a column per camera (the phone last), and where each picture and each stay of the location
 * history falls in its moment.
 *
 * @module
 */

import type { Laid } from "../../places/model.ts";
import { cameraOf, momentOf } from "../../time/model.ts";

/** A gap this long starts a new moment. */
export const MOMENT_GAP_MS = 2 * 3_600_000;

/** How tall a minute is, and the shortest and tallest a moment is drawn. */
export const PX_PER_MIN = 3;
export const MIN_PX = 72;
export const MAX_PX = 1200;

/** One moment: its pictures, its span, and how tall it is drawn. */
export interface Moment {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly height: number;
  readonly pictures: readonly (Laid & { readonly at: number })[];
}

/** How a phone names itself: these go in the last camera column, beside the location history. */
const PHONE = /iphone|pixel|galaxy|phone/i;

/** The camera columns: every camera with a timed picture, by name, the phones last. */
export const camerasOf = (pictures: readonly Laid[]): string[] =>
  [...new Set(pictures.filter((p) => p.taken).map((p) => cameraOf(p.picture)))].toSorted(
    (a, b) => Number(PHONE.test(a)) - Number(PHONE.test(b)) || a.localeCompare(b),
  );

/** The pictures with a time, as moments in time order. */
export const momentsOf = (pictures: readonly Laid[]): Moment[] => {
  const timed = pictures
    .flatMap((p) => {
      const at = momentOf(p);
      return at === undefined ? [] : [{ ...p, at }];
    })
    .toSorted((a, b) => a.at - b.at);
  const groups: (typeof timed)[] = [];
  for (const p of timed) {
    const last = groups.at(-1);
    const prev = last?.at(-1);
    if (last && prev && p.at - prev.at <= MOMENT_GAP_MS) last.push(p);
    else groups.push([p]);
  }
  return groups.map((g) => {
    const from = (g[0] as (typeof g)[number]).at;
    const to = (g.at(-1) as (typeof g)[number]).at;
    const height = Math.max(MIN_PX, Math.min(MAX_PX, ((to - from) / 60_000) * PX_PER_MIN));
    return { id: `m${from}`, from, to, height, pictures: g };
  });
};

/** Where a time falls in a moment, from 0 at its top to 1 at its foot. */
export const placeIn = (m: Pick<Moment, "from" | "to">, at: number): number =>
  m.to === m.from ? 0 : Math.max(0, Math.min(1, (at - m.from) / (m.to - m.from)));

/** A moment's heading: its day and its span of times, `Tue 24 Dec · 10:02–13:40`. */
export const momentLabel = (m: Moment): { readonly day: string; readonly span: string } => {
  const first = m.pictures[0]?.taken ?? "";
  const last = m.pictures.at(-1)?.taken ?? "";
  const d = new Date(`${first.slice(0, 10)}T00:00:00Z`);
  const day = Number.isNaN(d.getTime())
    ? first.slice(0, 10)
    : d.toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
  const a = first.slice(11, 16);
  const b = last.slice(11, 16);
  return { day, span: a === b ? a : `${a}–${b}` };
};

/** The words under a moment's heading: its first scene, else its first town. */
export const momentSub = (m: Moment): string | undefined => {
  const scene = m.pictures.find((p) => p.picture.facts.scene.length)?.picture.facts.scene[0];
  if (scene) return scene.split("|").at(-1);
  return m.pictures.find((p) => p.town)?.town;
};

/** A stay of the location history, as the server gives it. */
export interface Stay {
  readonly from: number;
  readonly to: number;
  readonly moving?: boolean;
  readonly town?: string;
  readonly country?: string;
}

/** The stays that fall in a moment, each with where it starts and ends in it. */
export const staysIn = (m: Pick<Moment, "from" | "to">, stays: readonly Stay[]) =>
  stays
    .filter((s) => s.to >= m.from && s.from <= m.to)
    .map((s) => ({ stay: s, top: placeIn(m, s.from), bottom: placeIn(m, s.to) }));
