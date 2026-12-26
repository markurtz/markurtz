// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A picture's place as every view says it: its name and its point together, with where it came
 * from. Rows show it short ("Ushuaia, AR · 54.8°S 68.3°W"), a picture's own screen whole
 * ("Ushuaia, Tierra del Fuego, Argentina · 54.79°S 68.29°W"), and its source goes on the hover:
 * From GPS in the file, From your track, Set by you, Best guess.
 *
 * @module
 */

import type { Picture } from "../../../app/albums/types.ts";
import type { Guessed } from "./guesses.ts";
import { SOURCE_WORDS } from "./words.ts";

/** Where a place came from. */
export type PlaceSource = keyof typeof SOURCE_WORDS;

/** A place's line. */
export interface PlaceLine {
  /** For a row: the name, short, and the point to a tenth of a degree. */
  readonly short: string;
  /** For a picture's own screen and the hover: every name, and the point to a hundredth. */
  readonly whole: string;
  /** Its names alone, short and whole: empty with none. */
  readonly names: { readonly short: string; readonly whole: string };
  /** Its point alone in words, short and whole: none with no point to say. */
  readonly pointText: { readonly short?: string; readonly whole?: string };
  /** The place's name alone, if it has one. */
  readonly name?: string;
  readonly point?: { readonly lat: number; readonly lon: number };
  readonly source?: PlaceSource;
  /** The source in words, for the hover. */
  readonly sourceText?: string;
}

/** A point in degrees, to some places: `54.79°S 68.29°W`. */
export const degreesOf = (p: { readonly lat: number; readonly lon: number }, places = 2): string =>
  `${Math.abs(p.lat).toFixed(places)}°${p.lat < 0 ? "S" : "N"} ${Math.abs(p.lon).toFixed(places)}°${p.lon < 0 ? "W" : "E"}`;

/** The place facts a line reads. */
export interface PlaceFacts {
  readonly lat?: number | string | undefined;
  readonly lon?: number | string | undefined;
  readonly location?: string | undefined;
  readonly town?: string | undefined;
  readonly state?: string | undefined;
  readonly country?: string | undefined;
  readonly countryCode?: string | undefined;
}

/** A number from a fact, which a waiting edit holds as text. */
const numberOf = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : undefined;
};

/** What a line says with no place. */
const NO_PLACE = "No place";

/** A place's names, short (its own name, or town, and country code) and whole (every name). */
export const namesOf = (f: PlaceFacts): { short: string; whole: string } => {
  const own = f.location ?? f.town;
  const short = own
    ? [own, f.countryCode ?? f.country]
    : [f.state, f.country].filter((v, i, all) => v && all.indexOf(v) === i);
  return {
    short: short.filter(Boolean).join(", "),
    whole: [f.location, f.town, f.state, f.country]
      .filter((v, i, all) => v && all.indexOf(v) === i)
      .join(", "),
  };
};

/** Names and a point, joined; "No place" with neither. */
const joined = (words: string, where: string | undefined): string =>
  [words, where].filter(Boolean).join(" · ") || NO_PLACE;

/** A line's words from its names and its point's, each kept apart as well as joined. */
const worded = (
  names: PlaceLine["names"],
  pointText: PlaceLine["pointText"],
): Pick<PlaceLine, "short" | "whole" | "names" | "pointText"> => ({
  short: joined(names.short, pointText.short),
  whole: joined(names.whole, pointText.whole),
  names,
  pointText,
});

/** A place's line from its facts and source. */
export const lineOf = (f: PlaceFacts, source?: PlaceSource): PlaceLine => {
  const lat = numberOf(f.lat);
  const lon = numberOf(f.lon);
  const point = lat !== undefined && lon !== undefined ? { lat, lon } : undefined;
  const names = namesOf(f);
  const name = f.location ?? f.town ?? f.state ?? f.country;
  return {
    ...worded(names, point ? { short: degreesOf(point, 1), whole: degreesOf(point, 2) } : {}),
    ...(name ? { name } : {}),
    ...(point ? { point } : {}),
    ...(source ? { source, sourceText: SOURCE_WORDS[source] } : {}),
  };
};

/**
 * A picture's place line. A guess for a picture with no place of its own is shown as the guess;
 * a place set by hand (`yours`) says so; one the file has is from its GPS.
 */
export const placeLine = (
  picture: Picture,
  { guess, yours }: { readonly guess?: Guessed | undefined; readonly yours?: boolean } = {},
): PlaceLine => {
  const f = picture.facts as PlaceFacts;
  const has =
    numberOf(f.lat) !== undefined || Boolean(f.location ?? f.town ?? f.state ?? f.country);
  if (!has && guess) {
    const line = lineOf(
      { ...guess.at },
      guess.how === "guess" ? "guess" : guess.track ? "track" : "file",
    );
    // A row says a guess's name alone, or its point when that is all it has; the whole says both.
    const name = guess.name ?? "";
    const point = line.point && degreesOf(line.point);
    return {
      ...line,
      ...worded(
        { short: name, whole: name },
        {
          ...(name ? {} : { short: guess.text }),
          ...(name ? (point ? { whole: point } : {}) : { whole: guess.text }),
        },
      ),
      ...(name ? { name } : {}),
    };
  }
  if (!has) return lineOf(f);
  return lineOf(f, yours ? "you" : numberOf(f.lat) !== undefined ? "file" : undefined);
};
