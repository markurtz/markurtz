// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the place and time tools work out on the page: a picture's facts with the changes collected
 * for it laid over them (so pins and timeline dots show where a picture will be), the changes a
 * place by hand or a fill makes, and the text a pasted place can be.
 *
 * @module
 */

import { parseStamp } from "../../meta/times.ts";
import type { Change, FactValue, Picture } from "../api.ts";
import { refersTo, refOf, nameOf, writableFiles } from "../store/media.ts";

/** The facts a place is, as one. */
export const PLACE_FACTS = ["lat", "lon", "town", "state", "country", "countryCode"] as const;

/** The town-level facts: all a picture only in the cloud can hold (the cloud never holds GPS). */
export const TOWN_FACTS = ["town", "state", "country", "countryCode"] as const;

/** A fact's value as a change keeps it: text. */
type Values = Readonly<Record<string, string | undefined>>;

/** A place as a town is found: a point, and its names. */
export interface Place {
  readonly lat: number;
  readonly lon: number;
  readonly town?: string | undefined;
  readonly state?: string | undefined;
  readonly country?: string | undefined;
  readonly countryCode?: string | undefined;
}

/** A value from a picture's facts, as text, for a change's `was`. */
export const textOfFact = (p: Picture, fact: string): FactValue => {
  const v = (p.facts as unknown as Record<string, unknown>)[fact];
  if (Array.isArray(v)) return v as string[];
  return v === undefined ? undefined : String(v);
};

/** Where a value a picture shows came from: a change collected for it, and why. */
export interface Pending {
  readonly source: "suggested" | "changed";
  readonly reason?: string | undefined;
  /** The change, to open or drop. */
  readonly change: string;
}

/** A picture as it will be once the changes collected for it are written. */
export interface Laid {
  readonly picture: Picture;
  /** Its place, the changes' over the file's. */
  readonly lat?: number | undefined;
  readonly lon?: number | undefined;
  readonly taken?: string | undefined;
  readonly zone?: string | undefined;
  readonly town?: string | undefined;
  readonly state?: string | undefined;
  readonly country?: string | undefined;
  readonly countryCode?: string | undefined;
  /** For each fact a change sets, where it came from. */
  readonly pending: Readonly<Record<string, Pending>>;
}

/** A number from a fact's text, or nothing. */
const num = (v: FactValue): number | undefined => {
  if (typeof v !== "string" || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * The changes laid over each picture, in the order they were collected (the last one wins). A
 * cleared name ("") leaves the picture without it.
 */
export const layOver = (pictures: readonly Picture[], changes: readonly Change[]): Laid[] => {
  const keyed = changes.filter((c) => Object.keys(c.set).some((f) => LAID.has(f)));
  return pictures.map((p) => {
    let { lat, lon, zone, town, state, country, countryCode } = p.facts;
    let taken = p.facts.taken?.replace("T", " ");
    const pending: Record<string, Pending> = {};
    for (const c of keyed) {
      if (!c.targets.some((t) => refersTo(t.ref, p))) continue;
      for (const [fact, value] of Object.entries(c.set)) {
        if (!LAID.has(fact)) continue;
        const text = typeof value === "string" && value !== "" ? value : undefined;
        if (fact === "lat") lat = num(value);
        else if (fact === "lon") lon = num(value);
        // A time typed with a T, or seconds' fractions, is read as the files write it.
        else if (fact === "taken") taken = text && (parseStamp(text)?.local ?? text);
        else if (fact === "zone") zone = text;
        else if (fact === "town") town = text;
        else if (fact === "state") state = text;
        else if (fact === "country") country = text;
        else countryCode = text;
        pending[fact] = {
          source: c.source === "suggestion" ? "suggested" : "changed",
          reason: c.reason,
          change: c.id,
        };
      }
    }
    return { picture: p, lat, lon, taken, zone, town, state, country, countryCode, pending };
  });
};

/**
 * The changes a tool builds on: those made by hand. A suggestion waits to be accepted, so a tool
 * never carries its value into a change of its own (dropping the suggestion would leave it there).
 */
export const editsOf = (changes: readonly Change[]): Change[] =>
  changes.filter((c) => c.source !== "suggestion");

/** The place and time facts a fill takes as known. */
const KNOWN: ReadonlySet<string> = new Set([...PLACE_FACTS, "taken", "zone"]);

/**
 * The place and time facts set by hand on pictures with files here, not written yet, for each of
 * their files: a fill takes them as the files' own, so a place just set is lent to its neighbors.
 */
export const knownOf = (
  pictures: readonly Picture[],
  changes: readonly Change[],
): { file: string; set: Record<string, string> }[] => {
  const edits = editsOf(changes);
  return pictures.flatMap((p) => {
    if (!p.stack) return [];
    const set: Record<string, string> = {};
    for (const c of edits) {
      if (!c.targets.some((t) => refersTo(t.ref, p))) continue;
      for (const [fact, value] of Object.entries(c.set))
        if (KNOWN.has(fact) && typeof value === "string") set[fact] = value;
    }
    return Object.keys(set).length ? writableFiles(p).map((file) => ({ file, set })) : [];
  });
};

/** How many of the pictures have a suggestion waiting for any of these facts. */
export const waitingOn = (laid: readonly Laid[], facts: readonly string[]): number =>
  laid.filter((l) => facts.some((f) => l.pending[f]?.source === "suggested")).length;

/** The facts {@link layOver} follows. */
const LAID: ReadonlySet<string> = new Set(["lat", "lon", "taken", "zone", ...TOWN_FACTS]);

/**
 * A picture's key for a change id that outlasts a folder going on or offline (its id doesn't):
 * its leading file, else its cloud copy, else its fingerprint. Not the fingerprint first: two
 * copies of one picture share it, and each needs its own change.
 */
export const keyOfPicture = (p: Picture): string =>
  p.stack?.files[0]?.file ??
  (p.cloud ? `${p.cloud.ref.album}#${p.cloud.ref.entry}` : (p.stack?.fingerprint ?? p.id));

/** A short key for a set of pictures, so a second change to the same ones replaces the first. */
export const keyOfIds = (ids: readonly string[]): string => {
  let h = 0;
  for (const ch of ids.toSorted().join("\n")) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return `${ids.length}-${(h >>> 0).toString(36)}`;
};

/** The pictures, for a title: a name, or how many. */
export const namedPictures = (pictures: readonly Picture[]): string =>
  pictures.length === 1 ? fileNameOf(pictures[0] as Picture) : `${pictures.length} pictures`;

/** A picture's file name without its folders, short enough for a toast or a card. */
export const fileNameOf = (p: Picture): string => {
  const name = nameOf(p);
  return name.slice(name.lastIndexOf("/") + 1);
};

/** A change that sets some facts on some pictures, with what each had. */
export const changeOf = (
  kind: string,
  title: string,
  pictures: readonly Picture[],
  set: Values,
  more: { readonly source?: "edit" | "suggestion"; readonly reason?: string } = {},
): Change => ({
  id: `${kind}:${keyOfIds(pictures.map(keyOfPicture))}`,
  title,
  set,
  add: [],
  remove: [],
  targets: pictures.map((p) => ({
    ref: refOf(p),
    was: Object.fromEntries(Object.keys(set).map((f) => [f, textOfFact(p, f)])),
  })),
  source: more.source ?? "edit",
  ...(more.reason === undefined ? {} : { reason: more.reason }),
});

/**
 * A place's facts as a change sets them: the point to six places, and every name, cleared ("")
 * where the place has none, so no name of the old place stays behind.
 */
export const placeValues = (place: Place): Record<string, string> => ({
  lat: place.lat.toFixed(6),
  lon: place.lon.toFixed(6),
  ...Object.fromEntries(TOWN_FACTS.map((f) => [f, place[f] ?? ""])),
});

/**
 * The changes that put pictures at a place: one for the pictures with local files (the point and
 * its names), one for those only in the cloud (its names alone: an exact point needs the file).
 */
export const placeChanges = (pictures: readonly Picture[], place: Place): Change[] => {
  const here = pictures.filter((p) => p.where !== "cloud");
  const cloud = pictures.filter((p) => p.where === "cloud");
  const named = place.town ?? `${place.lat.toFixed(4)}, ${place.lon.toFixed(4)}`;
  const values = placeValues(place);
  const town = Object.fromEntries(TOWN_FACTS.map((f) => [f, values[f] as string]));
  return [
    ...(here.length
      ? [changeOf("place", `Place: ${named} for ${namedPictures(here)}`, here, values)]
      : []),
    ...(cloud.length && TOWN_FACTS.some((f) => town[f])
      ? [changeOf("town", `Town: ${named} for ${namedPictures(cloud)}`, cloud, town)]
      : []),
  ];
};

/**
 * A place from pasted text: `-54.80, -68.30`, `-54.80 -68.30`, or a map link with `@-54.80,-68.30`
 * or `q=-54.80,-68.30` in it. Nothing for text that isn't one, or a point off the globe.
 */
export const parsePoint = (text: string): { lat: number; lon: number } | undefined => {
  const t = text.trim();
  const m =
    /[@=](-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/.exec(t) ??
    /^(-?\d+(?:\.\d+)?)°?\s*[,\s]\s*(-?\d+(?:\.\d+)?)°?$/.exec(t);
  if (!m) return undefined;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : undefined;
};

/** A picture's place, to copy: its point and names, if it has a point. */
export const placeOfPicture = (laid: Laid): Place | undefined =>
  laid.lat === undefined || laid.lon === undefined
    ? undefined
    : {
        lat: laid.lat,
        lon: laid.lon,
        town: laid.town,
        state: laid.state,
        country: laid.country,
        countryCode: laid.countryCode,
      };

/** A fill's suggestion for one picture, as the server gives it. */
export interface Suggested {
  readonly target: number;
  readonly set: Readonly<Record<string, string>>;
  readonly was: Readonly<Record<string, string>>;
  readonly reasons: readonly string[];
}

/** A fill's suggestions as changes: one a picture, each with its reasons, so each can be dropped. */
export const suggestionChanges = (
  kind: "places" | "all",
  targets: readonly Picture[],
  suggestions: readonly Suggested[],
): Change[] =>
  suggestions.flatMap((s) => {
    const p = targets[s.target];
    if (!p) return [];
    const facts = Object.keys(s.set);
    const what = facts.some((f) => (PLACE_FACTS as readonly string[]).includes(f))
      ? facts.some((f) => f === "taken" || f === "zone")
        ? "Place and time"
        : "Place"
      : "Time";
    const reason =
      s.reasons.join("; ") || (kind === "places" ? "Suggest places" : "Suggest places and times");
    return [
      {
        id: `fill:${keyOfPicture(p)}`,
        title: `${what} for ${nameOf(p)}`,
        set: s.set,
        add: [],
        remove: [],
        targets: [{ ref: refOf(p), was: s.was }],
        source: "suggestion" as const,
        reason,
      },
    ];
  });
