// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the meta engine fills in for a page's pictures, as each view marks it: a place or time
 * filled for you (a teal spark, its source on hover), or a best guess (an amber "?", its reasons
 * on hover, ✓ to accept). A value from the file or typed by hand has no entry.
 *
 * The guesses come from Fill in over the page's pictures with files here, laid over the edits
 * waiting, so a time shifted by hand is the one the neighbors are lent from.
 *
 * @module
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { type Held, media } from "../pictures/model.ts";
import { shortTime } from "./time-text.ts";
import { SOURCE_WORDS } from "./words.ts";
import {
  fillEdits,
  PLACE_FACTS,
  placeText,
  type Spot,
  spotOf,
  type Suggestion,
  timeText,
} from "./model.ts";

/** How a value was filled for you: surely (a spark), or as a best guess (a "?"). */
export type GuessHow = "auto" | "guess";

/** One filled value: what it would be, why, and the edits that keep a guess. */
export interface Guessed {
  readonly how: GuessHow;
  /** The value in words, as the row shows it. */
  readonly text: string;
  /** Where it came from, or why it is the best guess, for the hover. */
  readonly reasons: readonly string[];
  /** The edits that accept it: only on a guess. */
  readonly accept?: readonly Held[];
  /** A time's clock reading and zone, for a view to say in its own short form. */
  readonly taken?: string;
  readonly zone?: string;
  /** A place's name in words, when the fill names one: its point alone has none. */
  readonly name?: string;
  /** A place that came from the track at the picture's time. */
  readonly track?: true;
  /** Where a place puts the picture, for its pin. */
  readonly at?: { readonly lat: number; readonly lon: number };
}

/** A picture's filled place and time. */
export interface Guesses {
  readonly place?: Guessed;
  readonly time?: Guessed;
}

/** The time facts a fill sets. */
const TIME_FACTS = ["taken", "zone"] as const;

/** The facts a note is about that make it a time's, not a place's. */
const TIME_NOTE_FACTS: ReadonlySet<string> = new Set(["taken", "zone"]);

/** The reason the fill gives for a place from the track: what makes its source the track. */
const TRACK_REASON = "from the track at its time";

/** A reason as a hover says it: a sentence. */
const said = (reason: string): string => {
  const r = (reason === TRACK_REASON ? SOURCE_WORDS.track : reason)
    .replace(
      /^the phone's time zone in the Timeline then$/,
      "Your phone's zone in your location history",
    )
    .replace(/^the time zone where it was taken/, "The time zone where it was taken");
  return r.charAt(0).toUpperCase() + r.slice(1);
};

/** One part of a suggestion, place or time, as a filled value, or none when it sets neither. */
export const guessedOf = (
  spot: Spot,
  found: Suggestion,
  part: "place" | "time",
): Guessed | undefined => {
  const facts: readonly string[] = part === "place" ? PLACE_FACTS : TIME_FACTS;
  const now = spot.picture.facts as unknown as Readonly<Record<string, unknown>>;
  // Only what the fill would change: a value it says again is the picture's own, not a fill's.
  const set = Object.fromEntries(
    Object.entries(found.set).filter(
      ([f, v]) => facts.includes(f) && String(now[f] ?? "") !== String(v ?? ""),
    ),
  );
  if (!Object.keys(set).length) return undefined;
  const after = spotOf({
    ...spot.picture,
    facts: { ...spot.picture.facts, ...set } as Picture["facts"],
  });
  // A town named from the file's own GPS, near enough, has no reason: it is from the file.
  const notes = found.notes.filter(
    (n) => n.facts.some((f) => TIME_NOTE_FACTS.has(f)) === (part === "time"),
  );
  const reasons = notes.map((n) => n.reason);
  const shown = reasons.length ? reasons : part === "place" ? ["From GPS in the file"] : [];
  // Sure when every source says so (or none is named: the file's own GPS).
  const how: GuessHow = notes.every((n) => n.sure) ? "auto" : "guess";
  const text =
    part === "place"
      ? placeText(after)
      : after.taken
        ? shortTime(after.taken, after.zone)
        : timeText(after);
  // Its edit is named for what it fills, with the reasons that are about that.
  const accept = fillEdits([spot], [{ ...found, target: 0, set, reasons: shown }], part);
  const at =
    part === "place" && after.lat !== undefined && after.lon !== undefined
      ? { lat: after.lat, lon: after.lon }
      : undefined;
  const name =
    part === "place"
      ? [after.location ?? after.town, after.country].filter(Boolean).join(", ")
      : "";
  return {
    how,
    text,
    reasons: shown.map(said),
    ...(name ? { name } : {}),
    ...(part === "place" && reasons.includes(TRACK_REASON) ? { track: true as const } : {}),
    ...(how === "guess" ? { accept } : {}),
    ...(at ? { at } : {}),
    ...(part === "time" && after.taken ? { taken: after.taken } : {}),
    ...(part === "time" && after.zone ? { zone: after.zone } : {}),
  };
};

/**
 * The place and time facts a picture's edits waiting have changed, as the fill takes them. Only
 * pictures with files here are asked about, so each has its own files' facts.
 */
const knownOf = (s: Spot): { file: string; set: Record<string, string> } | undefined => {
  const own = s.picture.stack?.facts as unknown as Record<string, unknown>;
  const now = s.picture.facts as unknown as Record<string, unknown>;
  const set: Record<string, string> = {};
  for (const f of [...PLACE_FACTS, ...TIME_FACTS])
    // A waiting edit holds a number as text: the same value either way is no change.
    if (String(own[f] ?? "") !== String(now[f] ?? ""))
      set[f] = now[f] === undefined ? "" : String(now[f]);
  return Object.keys(set).length ? { file: s.files[0] as string, set } : undefined;
};

/** Whether a picture lacks a place or a time Fill in could give. */
const lacks = (s: Spot): boolean =>
  // A named place is a place: it needs no town beside its name.
  s.lat === undefined || !(s.location || s.town) || !s.country || !s.taken || !s.zone;

/** Fill in's guesses, by picture id, and why each location history file it couldn't read wasn't used. */
export interface Filled {
  readonly guesses: ReadonlyMap<string, Guesses>;
  readonly unread: readonly string[];
}

/** Nothing guessed. */
const NOTHING: Filled = { guesses: new Map(), unread: [] };

/** Fill in's guesses for the pictures asked, the rest of the page lent from; none if it fails. */
const guessesFor = async (all: readonly Spot[], asked: readonly Spot[]): Promise<Filled> => {
  const known = all.flatMap((s) => knownOf(s) ?? []);
  const next = new Map<string, Guesses>();
  let got: { suggestions: Suggestion[]; unread?: readonly string[] };
  try {
    got = await media<typeof got>("/places/fill", {
      kind: "all",
      targets: asked.map((s) => s.files),
      context: all.filter((s) => !lacks(s)).flatMap((s) => s.files),
      ...(known.length ? { known } : {}),
    });
  } catch {
    // No guesses is the same as none found: the values stay as they are.
    return { guesses: next, unread: [] };
  }
  for (const f of got.suggestions) {
    const s = asked[f.target];
    if (!s) continue;
    const place = guessedOf(s, f, "place");
    const time = guessedOf(s, f, "time");
    if (place || time)
      next.set(s.picture.id, { ...(place ? { place } : {}), ...(time ? { time } : {}) });
  }
  return { guesses: next, unread: got.unread ?? [] };
};

/**
 * The page's pictures' filled places and times, asked once, outside the Pictures row: Needs you
 * counts the guesses still to check across the site with it.
 */
export const guessesOf = async (
  pictures: readonly Picture[],
): Promise<ReadonlyMap<string, Guesses>> => {
  const spots = pictures.map(spotOf).filter((s) => s.files.length);
  const asked = spots.filter(lacks);
  return (asked.length ? await guessesFor(spots, asked) : NOTHING).guesses;
};

/** How long to wait after a change before asking again, in ms. */
export const GUESS_WAIT = 400;

/** The page's pictures' filled places and times. */
export const useGuesses = (pictures: readonly Picture[]): Filled => {
  const spots = useMemo(() => pictures.map(spotOf).filter((s) => s.files.length), [pictures]);
  // Ask again only when what the fill reads changes: the files and their place and time.
  const key = useMemo(
    () =>
      JSON.stringify(
        spots.map((s) => [
          s.files[0],
          s.taken,
          s.zone,
          s.lat,
          s.lon,
          s.location,
          s.town,
          s.country,
        ]),
      ),
    [spots],
  );
  const [found, setFound] = useState(NOTHING);
  const latest = useRef(spots);
  useEffect(() => {
    latest.current = spots;
  });
  useEffect(() => {
    const all = latest.current;
    // A key of no files asks nothing.
    const asked = key === "[]" ? [] : all.filter(lacks);
    if (!asked.length) {
      // oxlint-disable-next-line react/set-state-in-effect -- nothing to ask: no guesses
      setFound(NOTHING);
      return undefined;
    }
    let live = true;
    const wait = setTimeout(async () => {
      const next = await guessesFor(all, asked);
      if (live) setFound(next);
    }, GUESS_WAIT);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [key]);
  return found;
};
