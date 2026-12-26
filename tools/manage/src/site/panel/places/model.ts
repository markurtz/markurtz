// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Places and times' sums: where each picture is and when it was taken (its files' facts with the
 * edits waiting laid over them), and the edits a place, a time shift, a zone or a fill makes, one
 * a picture, each waiting for Save edits like every other edit to the photo files.
 *
 * @module
 */

import type { Picture } from "../../../app/albums/types.ts";
import {
  instant,
  localAt,
  parseStamp,
  shiftLocal,
  shiftText,
  wallMs,
  zoneAt,
  zoneFor,
} from "../../../meta/times.ts";
import type { CloudRef, FileEdit, Held } from "../pictures/model.ts";
import { PLACE_WORDS as W } from "../words.ts";
import { degrees } from "./names.ts";
import { TIME_FIELD_WORDS } from "./words.ts";

/** The facts a place is, as one. */
export const PLACE_FACTS = [
  "lat",
  "lon",
  "location",
  "town",
  "state",
  "country",
  "countryCode",
] as const;

/** A place as the picker sets it: a named place or a town, a region, and its point. */
export interface Town {
  readonly lat?: number;
  readonly lon?: number;
  /** A named place with no town needed, such as "Neko Harbor". */
  readonly location?: string;
  readonly town?: string;
  readonly state?: string;
  readonly country?: string;
  readonly countryCode?: string;
}

/** Where and when a picture is, as it will be once the edits waiting are written. */
export interface Spot {
  readonly picture: Picture;
  /** Its leading file first; none for a picture only in the cloud. */
  readonly files: readonly string[];
  /** Its copy on the site, for a picture the site alone has: edits go there instead. */
  readonly cloud?: CloudRef;
  readonly name: string;
  /** The camera it came from, as the scan names it (its serial, else make and model). */
  readonly camera?: string;
  /** The camera's name as Toolkit would show it, such as "Canon EOS R8". */
  readonly cameraName?: string;
  readonly lat?: number;
  readonly lon?: number;
  /** Its clock reading, `YYYY-MM-DD HH:MM:SS`. */
  readonly taken?: string;
  readonly zone?: string;
  readonly location?: string;
  readonly town?: string;
  /** Its region, which is all some places far from a town have. */
  readonly state?: string;
  readonly country?: string;
}

/** A number from a fact, which a waiting edit holds as text. */
const numberOf = (value: unknown): number | undefined => {
  const n = typeof value === "number" ? value : Number(value);
  return value !== undefined && value !== "" && Number.isFinite(n) ? n : undefined;
};

/** A picture's file name, short. */
export const fileName = (p: Picture): string => {
  const path = p.stack?.files[0]?.file ?? p.cloud?.name ?? p.id;
  return path.slice(path.lastIndexOf("/") + 1);
};

/** Where and when a picture is. */
export const spotOf = (picture: Picture): Spot => {
  const f = picture.facts;
  const stamp = f.taken ? parseStamp(f.taken) : undefined;
  const lat = numberOf(f.lat);
  const lon = numberOf(f.lon);
  const zone = f.zone ?? stamp?.zone;
  const cameraName =
    picture.stack?.gear?.find((g) => g.kind === "camera")?.name ?? picture.cloud?.camera;
  const camera = picture.stack?.camera ?? cameraName;
  return {
    picture,
    files: picture.stack?.files.map((s) => s.file) ?? [],
    ...(!picture.stack && picture.cloud ? { cloud: picture.cloud.ref } : {}),
    name: fileName(picture),
    ...(camera ? { camera } : {}),
    ...(cameraName ? { cameraName } : {}),
    ...(lat !== undefined && lon !== undefined ? { lat, lon } : {}),
    ...(stamp ? { taken: stamp.local } : {}),
    ...(zone ? { zone } : {}),
    ...(f.location ? { location: f.location } : {}),
    ...(f.town ? { town: f.town } : {}),
    ...(f.state ? { state: f.state } : {}),
    ...(f.country ? { country: f.country } : {}),
  };
};

/** A picture's place in words: its town and country, its point, or none. */
export const placeText = (s: Spot): string => {
  const named = [s.location ?? s.town ?? s.state, s.country]
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .join(", ");
  if (named) return named;
  return s.lat !== undefined && s.lon !== undefined
    ? degrees({ lat: s.lat, lon: s.lon })
    : W.noPlace;
};

/** A picture's time in words: its clock reading and zone, or none. */
export const timeText = (s: Spot): string =>
  s.taken ? `${s.taken.slice(0, 19)}${s.zone ? ` ${s.zone}` : ""}` : W.noTime;

/** Whether a latitude and longitude are a place on Earth a camera could have been: not 0, 0. */
const isPoint = (lat: number, lon: number): boolean =>
  Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

/** A point as the tool itself shows one: `54.79°S 68.29°W`, the degree signs and comma optional. */
const SHOWN_POINT = /^\s*(\d+(?:\.\d+)?)\s*°?\s*([NS])\s*[, ]\s*(\d+(?:\.\d+)?)\s*°?\s*([EW])\s*$/i;

/**
 * A point typed as `lat, lon`, or pasted back as the tool shows it (`54.79°S 68.29°W`); "off" for one no place on Earth has (past 90 or 180 degrees) or
 * 0, 0, which is what a camera writes with no GPS fix; nothing for other words.
 */
export const parsePoint = (text: string): { lat: number; lon: number } | "off" | undefined => {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  const shown = m ? null : SHOWN_POINT.exec(text);
  if (!m && !shown) return undefined;
  const lat = shown
    ? Number(shown[1]) * ((shown[2] as string).toUpperCase() === "S" ? -1 : 1)
    : Number(m?.[1]);
  const lon = shown
    ? Number(shown[3]) * ((shown[4] as string).toUpperCase() === "W" ? -1 : 1)
    : Number(m?.[2]);
  return isPoint(lat, lon) ? { lat, lon } : "off";
};

/** A town's facts, as an edit sets them: each one it names, the rest cleared. */
export const townSet = (town: Town): { set: Record<string, string>; clear: string[] } => {
  const set: Record<string, string> = {};
  const clear: string[] = [];
  for (const fact of PLACE_FACTS) {
    const value = town[fact];
    if (value === undefined || value === "") clear.push(fact);
    else set[fact] = String(value);
  }
  return { set, clear };
};

/** A place in words: its name, town and country, or its point. */
export const townText = (town: Town): string =>
  // Each name once: a region named as its country ("Antarctica, Antarctica") says it once.
  [town.location, town.town, town.state, town.country]
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .join(", ") ||
  (town.lat !== undefined && town.lon !== undefined
    ? degrees({ lat: town.lat, lon: town.lon })
    : W.noPlace);

/** Whether a picture has a GPS point of its own, from its file. */
export const ownGps = (s: Spot): boolean => {
  const own = s.picture.stack?.facts as Partial<Picture["facts"]> | undefined;
  return own?.lat !== undefined && own.lon !== undefined;
};

/** The pictures an edit can reach: those with files here, and those the site alone has. */
export const reachable = (spots: readonly Spot[]): Spot[] =>
  spots.filter((s) => s.files.length || s.cloud);

/** Where one picture's edit goes: its files, or its copy on the site. */
export const targetOf = (s: Spot): Pick<FileEdit, "files" | "cloud"> =>
  s.files.length ? { files: s.files } : { files: [], cloud: s.cloud ? [s.cloud] : [] };

/** The facts of a place the site keeps without the file: all but the exact point. */
const SITE_PLACE = new Set(["location", "town", "state", "country", "countryCode"]);

/**
 * The edits that put some pictures at a place: one for them all. A picture with its own GPS point
 * keeps it and takes only the place's names, unless `replace` says to move it to the place's point.
 */
export const placeEdits = (
  spots: readonly Spot[],
  town: Town,
  {
    replace = false,
    keepCountry = false,
  }: { readonly replace?: boolean; readonly keepCountry?: boolean } = {},
): Held[] => {
  const reach = reachable(spots);
  if (!reach.length) return [];
  const all = townSet(town);
  const { set } = all;
  // A name of your own whose country isn't known leaves each picture the country it has.
  const clear = keepCountry
    ? all.clear.filter((f) => f !== "country" && f !== "countryCode")
    : all.clear;
  const title = W.placeSet(townText(town), reach.length);
  const local = reach.filter((s) => s.files.length);
  const site = reach.flatMap((s) => (!s.files.length && s.cloud ? [s.cloud] : []));
  // The site keeps a town, not the exact point: that needs the picture's own file.
  const siteSet = Object.fromEntries(Object.entries(set).filter(([f]) => SITE_PLACE.has(f)));
  const siteClear = clear.filter((f) => SITE_PLACE.has(f));
  // A place names where its pictures were; a picture's own GPS point stays its own unless the
  // picker's Replace says otherwise. A place with no point of its own leaves every point alone.
  const noPoint = town.lat === undefined || town.lon === undefined;
  const pointed = (s: Spot): boolean => noPoint || (!replace && ownGps(s));
  const named = local.filter(pointed);
  const moved = local.filter((s) => !pointed(s));
  const one = (group: readonly Spot[], to: Record<string, string>, off: readonly string[]) =>
    group.length
      ? [
          {
            title,
            edit: {
              files: group.flatMap((s) => s.files),
              set: to,
              ...(off.length ? { clear: [...off] } : {}),
            },
          },
        ]
      : [];
  return [
    ...one(moved, set, clear),
    ...one(named, siteSet, siteClear),
    ...(site.length
      ? [
          {
            title,
            edit: {
              files: [],
              cloud: site,
              set: siteSet,
              ...(siteClear.length ? { clear: siteClear } : {}),
            },
          },
        ]
      : []),
  ];
};

/** What a time becomes: shifted, or given a zone keeping the moment or the clock reading. */
export type TimeOp =
  | { readonly kind: "shift"; readonly ms: number }
  /** A camera's clock put right: moved, then given the zone it should have had (if one). */
  | { readonly kind: "clock"; readonly ms: number; readonly zone?: string }
  | { readonly kind: "zone"; readonly zone: string; readonly keep: "moment" | "clock" };

/** What one picture's time and zone become, or nothing when the op leaves it as it is. */
export const movedOf = (
  s: Spot,
  op: TimeOp,
): { readonly taken: string; readonly zone?: string } | undefined => {
  if (!s.taken) return undefined;
  if (op.kind === "shift") return { taken: shiftLocal(s.taken, op.ms) };
  if (op.kind === "clock") {
    const taken = shiftLocal(s.taken, op.ms);
    return op.zone && op.zone !== s.zone ? { taken, zone: op.zone } : { taken };
  }
  // A zone's name gives the offset it kept at the picture's moment, when the moment is known.
  const zone =
    op.keep === "moment" && s.zone
      ? zoneAt(op.zone, instant(s.taken, s.zone))
      : zoneFor(op.zone, s.taken);
  if (!zone || zone === s.zone) return undefined;
  const taken =
    op.keep === "moment" && s.zone
      ? localAt(instant(s.taken, s.zone), zone, s.taken.includes("."))
      : s.taken;
  return { taken, zone };
};

/** Which of a picture's moment and clock reading a zone keeps, in words. */
export const keepWords = (keep: "moment" | "clock"): string =>
  keep === "moment" ? W.keepMoment : W.keepClock;

/** The op in words, for an edit's title. */
export const opText = (op: TimeOp): string =>
  op.kind === "shift"
    ? W.shifted(shiftText(op.ms))
    : op.kind === "clock"
      ? W.clocked(shiftText(op.ms), op.zone)
      : W.zoned(op.zone, keepWords(op.keep));

/** The edits a time op makes: one a picture, as each moves to its own time. */
export const timeEdits = (spots: readonly Spot[], op: TimeOp, title = opText(op)): Held[] =>
  reachable(spots).flatMap((s): Held[] => {
    const moved = movedOf(s, op);
    if (!moved) return [];
    const set: Record<string, string> = {};
    if (moved.taken !== s.taken) set["taken"] = moved.taken;
    if (moved.zone) set["zone"] = moved.zone;
    return Object.keys(set).length
      ? [{ title: `${title}: ${s.name}`, edit: { ...targetOf(s), set } }]
      : [];
  });

/** The span the pictures' times cover, in ms, with half a day either side; none without times. */
export const spanOf = (spots: readonly Spot[]): { from: number; to: number } | undefined => {
  const at = spots.flatMap((s) =>
    s.taken ? [s.zone ? instant(s.taken, s.zone) : wallMs(s.taken)] : [],
  );
  if (!at.length) return undefined;
  const HALF_DAY = 12 * 3_600_000;
  return { from: Math.min(...at) - HALF_DAY, to: Math.max(...at) + HALF_DAY };
};

/** A fill's suggestion, as the places routes give it. */
export interface Suggestion {
  readonly target: number;
  readonly set: Readonly<Record<string, string>>;
  readonly reasons: readonly string[];
  /** Each reason with the facts it is for, and whether its source is sure. */
  readonly notes: readonly {
    readonly reason: string;
    readonly facts: readonly string[];
    readonly sure?: true;
  }[];
}

/**
 * A fill's suggestions as edits: one a picture, with the reasons in its words, named for the
 * part it fills (a place, unless it is a time's).
 */
export const fillEdits = (
  spots: readonly Spot[],
  found: readonly Suggestion[],
  part: "place" | "time" = "place",
): Held[] =>
  found.flatMap((f): Held[] => {
    const s = spots[f.target];
    if (!s || !Object.keys(f.set).length) return [];
    return [
      {
        title: (part === "time" ? W.filledTime : W.filled)(s.name, f.reasons.join(", ")),
        edit: { files: s.files, set: { ...f.set } },
      },
    ];
  });

/**
 * The edit that gives one picture a time and zone of its own, or none when they are as they are.
 * A time typed to the second leaves the file's hundredths alone where the second is the same, and
 * a zone of "" takes the picture's zone off.
 */
export const timeSetEdits = (s: Spot, taken: string, zone?: string): Held[] => {
  if (!reachable([s]).length) return [];
  const set: Record<string, string> = {};
  const same = taken === s.taken || (!taken.includes(".") && taken === s.taken?.slice(0, 19));
  if (!same) set["taken"] = taken;
  if (zone && zone !== s.zone) set["zone"] = zone;
  const clear = zone === "" && s.zone ? (["zone"] as const) : [];
  return Object.keys(set).length || clear.length
    ? [
        {
          title: TIME_FIELD_WORDS.set(s.name),
          edit: {
            ...targetOf(s),
            ...(Object.keys(set).length ? { set } : {}),
            ...(clear.length ? { clear } : {}),
          },
        },
      ]
    : [];
};

/**
 * The edits that take some pictures' place names off: one for those with files here, one for
 * those the site alone has. A picture's own GPS point stays: it is where it was taken.
 */
export const placeClearEdits = (spots: readonly Spot[], title: string): Held[] => {
  const named = reachable(spots).filter((s) => s.location || s.town || s.state || s.country);
  const names = [...SITE_PLACE];
  const local = named.filter((s) => s.files.length);
  const site = named.flatMap((s) => (!s.files.length && s.cloud ? [s.cloud] : []));
  return [
    ...(local.length
      ? [{ title, edit: { files: local.flatMap((s) => s.files), set: {}, clear: names } }]
      : []),
    ...(site.length ? [{ title, edit: { files: [], cloud: site, set: {}, clear: names } }] : []),
  ];
};
