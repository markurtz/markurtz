// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A picture's file in its item's record, from its facts: its time with its zone, its town (never
 * its own spot), its camera and exposure, its words and its tags. The file's words win; where it
 * has none, the record keeps its own (set with `media catalog set`). Tags join by the run's mode.
 *
 * @module
 */

import { TAG_GROUPS, type RecordFile, type TagGroup } from "@markurtz/media-contract/records";
import type { Facts, FileInfo } from "../meta/facts.ts";
import { OWNER } from "../meta/engine.ts";
import { joinTags, type TAG_MODES } from "../catalog/set.ts";
import type { Candidate } from "./match.ts";

/** The license public pictures carry. */
export const PUBLIC_LICENSE = "CC BY-NC 4.0";

/** The settings a picture was taken with, as exiftool gives them. */
export interface Exposure {
  readonly focal?: number;
  readonly aperture?: number;
  /** Seconds. */
  readonly seconds?: number;
  readonly iso?: number;
}

/** A picture ready to sync: matched by its fingerprint, with all it says about itself. */
export interface Picture extends Candidate {
  readonly facts: Facts;
  readonly info: FileInfo;
  readonly exposure: Exposure;
  /** Its town's center, for the map. */
  readonly pin?: readonly [number, number] | undefined;
}

/** A capture time as the record keeps it: `2024-12-28T09:25:01-03:00`. */
export const takenOf = (facts: Facts): string | undefined =>
  facts.taken ? `${facts.taken.slice(0, 19).replace(" ", "T")}${facts.zone ?? ""}` : undefined;

/** The camera's name: its model, with the maker in front when the model lacks it. */
export const cameraOf = (info: FileInfo): string | undefined => {
  const { make, model } = info;
  if (!model) return make;
  return make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : model;
};

/** A shutter time as people write it: `1/500`, `1/3`, and `0.5s` or `2s` from 0.4 s up. */
export const shutterText = (seconds: number): string => {
  if (seconds >= 0.4) return `${Math.round(seconds * 10) / 10}s`;
  return `1/${Math.round(1 / seconds)}`;
};

/** The exposure as the record keeps it, or nothing when the picture has none. */
export const exposureOf = (e: Exposure): RecordFile["exposure"] => {
  const out = {
    ...(e.focal ? { focal: Math.round(e.focal * 10) / 10 } : {}),
    ...(e.aperture ? { aperture: Math.round(e.aperture * 10) / 10 } : {}),
    ...(e.seconds ? { shutter: shutterText(e.seconds) } : {}),
    ...(e.iso ? { iso: Math.round(e.iso) } : {}),
  };
  return Object.keys(out).length ? out : undefined;
};

/** Where a picture was taken, at town level, or nothing when it doesn't say. */
export const placeOf = (p: Picture): RecordFile["place"] => {
  const f = p.facts;
  const out = {
    ...(f.town ? { town: f.town } : {}),
    ...(f.state ? { state: f.state } : {}),
    ...(f.country ? { country: f.country } : {}),
    ...(f.countryCode ? { code: f.countryCode.toUpperCase() } : {}),
    ...(f.town && p.pin ? { pin: [p.pin[0], p.pin[1]] as [number, number] } : {}),
  };
  return Object.keys(out).length ? out : undefined;
};

/** A picture's tags, by group. */
export const fileTags = (facts: Facts): { group: TagGroup; name: string }[] =>
  TAG_GROUPS.flatMap((group) => facts[group].map((name) => ({ group, name })));

/**
 * What a picture lacks that the site needs: a time and its zone, a place, and alt text (which
 * the record may have already, from `media catalog set --alt`).
 */
export const gapsOf = (p: Picture, before?: RecordFile): string[] => [
  ...(p.facts.taken ? [] : ["time"]),
  ...(p.facts.taken && !p.facts.zone ? ["time zone"] : []),
  ...(p.facts.town || p.facts.country ? [] : ["place"]),
  ...(p.facts.alt || before?.alt ? [] : ["alt text"]),
];

/** A picture's web copies as the record keeps them. */
export interface Made {
  readonly version: string;
  readonly width: number;
  readonly height: number;
  readonly widths: readonly number[];
  readonly preview: string;
}

/** The fields sync works out for a picture each run; any other field is left as it was. */
const SET_BY_SYNC = new Set([
  "n",
  "kind",
  "name",
  "fingerprint",
  "version",
  "draft",
  "width",
  "height",
  "widths",
  "taken",
  "place",
  "camera",
  "lens",
  "exposure",
  "title",
  "caption",
  "alt",
  "tags",
  "credit",
  "license",
  "preview",
]);

/** A record file's fields that sync doesn't set. */
const kept = (before: RecordFile | undefined): Partial<RecordFile> =>
  Object.fromEntries(Object.entries(before ?? {}).filter(([k]) => !SET_BY_SYNC.has(k)));

/** A field only when it has a value. */
const some = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  value === undefined ? {} : ({ [key]: value } as { [P in K]: V });

/**
 * A picture's file in the record.
 *
 * @param p The picture.
 * @param n Its number.
 * @param made Its web copies: new ones, or the record's when nothing went up.
 * @param before The record's file before the run, if it had one.
 * @param mode How the picture's tags join the record's.
 */
export const entryFor = (
  p: Picture,
  n: number,
  made: Made,
  before: RecordFile | undefined,
  mode: (typeof TAG_MODES)[number],
): RecordFile => {
  const word = (k: "title" | "caption" | "alt"): string | undefined => p.facts[k] ?? before?.[k];
  const alt = word("alt");
  const base: RecordFile = {
    // What sync doesn't set, such as a size set by hand, stays as the record had it.
    ...kept(before),
    n,
    kind: "image",
    name: p.name,
    fingerprint: p.fingerprint,
    version: made.version,
    // A picture with no alt text stays off the site until it has some.
    ...(before?.draft || !alt ? { draft: true as const } : {}),
    width: made.width,
    height: made.height,
    widths: [...made.widths],
    ...some("taken", takenOf(p.facts)),
    ...some("place", placeOf(p)),
    ...some("camera", cameraOf(p.info)),
    ...some("lens", p.info.lens),
    ...some("exposure", exposureOf(p.exposure)),
    ...some("title", word("title")),
    ...some("caption", word("caption")),
    ...some("alt", alt),
    ...some("tags", before?.tags),
    credit: before?.credit ?? OWNER,
    license: before?.license ?? PUBLIC_LICENSE,
    preview: made.preview,
  };
  return joinTags(base, fileTags(p.facts), before ? mode : "replace");
};

/** A record file's web copies, to keep when nothing goes up. */
export const madeOf = (f: RecordFile): Made => ({
  version: f.version,
  width: f.width as number,
  height: f.height as number,
  widths: f.widths as number[],
  preview: f.preview as string,
});
