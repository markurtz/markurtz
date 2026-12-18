// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the pictures in view hold, counted: what needs a look, and each Who, What and Scene tag,
 * place, camera, day and where they are. A picture counts under each of its tags, so Who, What and
 * Scene lines can add up to more than the pictures. Every line keeps its pictures' ids, so a click
 * picks them.
 *
 * @module
 */

import type { AlbumId, Change, Picture } from "../api.ts";
import { dayText } from "../model.ts";
import { touchedOf } from "../select/marks.ts";
import { WHERE_WORDS } from "../shared/marks.tsx";
import { statusOf } from "../store/media.ts";
import { leafOf } from "../views/gallery/layout.ts";

/** One line: its words, its full name on hover, and the pictures it counts. */
export interface Line {
  readonly key: string;
  readonly words: string;
  readonly title?: string | undefined;
  readonly ids: readonly string[];
}

/** One part of the breakdown. */
export interface Part {
  readonly key: string;
  readonly title: string;
  readonly lines: readonly Line[];
}

/** Lines from a grouping of pictures, most pictures first; ties keep the order they came. */
const linesOf = (
  pictures: readonly Picture[],
  keys: (p: Picture) => readonly string[],
  words: (key: string) => string,
  title?: (key: string) => string,
): Line[] => {
  const ids = new Map<string, string[]>();
  for (const p of pictures)
    for (const k of keys(p)) {
      const here = ids.get(k);
      if (here) here.push(p.id);
      else ids.set(k, [p.id]);
    }
  return [...ids]
    .map(([key, here]) => ({
      key,
      words: words(key),
      title: title?.(key),
      ids: here,
    }))
    .toSorted((a, b) => b.ids.length - a.ids.length);
};

/** The pictures in view that need a look, each kind a line; kinds with none are left out. */
export const needsOf = (
  pictures: readonly Picture[],
  album: AlbumId | undefined,
  changes: readonly Change[],
): Line[] => {
  const touched = touchedOf(changes, pictures);
  const kinds: readonly (readonly [string, string, (p: Picture) => boolean])[] = [
    ["suggested", "Suggestions to check", (p) => touched.get(p.id)?.suggestion === true],
    ["blocked", "Blocked from the site", (p) => statusOf(p, album) === "blocked"],
    ["place", "No place", (p) => !p.facts.town && !p.facts.country && p.facts.lat === undefined],
    ["time", "No time", (p) => !p.facts.taken],
    ["alt", "No alt text", (p) => !p.facts.alt],
    ["pair", "No original, or no export", (p) => p.stack?.alone !== undefined],
    ["disagree", "Files that disagree", (p) => (p.stack?.disagree?.length ?? 0) > 0],
  ];
  return kinds.flatMap(([key, words, needs]) => {
    const ids = pictures.filter(needs).map((p) => p.id);
    return ids.length ? [{ key, words, ids }] : [];
  });
};

/** A picture's camera: the name its record gives it, else its serial; none when unknown. */
const cameraOf = (p: Picture): string =>
  p.stack?.gear?.find((g) => g.kind === "camera")?.name ?? p.stack?.camera ?? "";

/** A picture's place, as finely as it is known: town, else state, else country. */
const placeOf = (p: Picture): string => p.facts.town ?? p.facts.state ?? p.facts.country ?? "";

/** A tag group's lines, with one for the pictures that have none of its tags. */
const tagLines = (pictures: readonly Picture[], group: "who" | "what" | "scene"): Line[] =>
  linesOf(
    pictures,
    (p) => (p.facts[group].length ? p.facts[group] : [""]),
    (t) => (t ? leafOf(t) : "None"),
    (t) => t.replaceAll("|", " › "),
  );

/** The breakdown of the pictures in view: Who, What, Scene, place, camera, day and where. */
export const partsOf = (pictures: readonly Picture[]): Part[] => [
  { key: "who", title: "Who", lines: tagLines(pictures, "who") },
  { key: "what", title: "What", lines: tagLines(pictures, "what") },
  { key: "scene", title: "Scene", lines: tagLines(pictures, "scene") },
  {
    key: "place",
    title: "Place",
    lines: linesOf(
      pictures,
      (p) => [placeOf(p)],
      (k) => k || "No place",
    ),
  },
  {
    key: "camera",
    title: "Camera",
    lines: linesOf(
      pictures,
      (p) => [cameraOf(p)],
      (k) => k || "Not known",
    ),
  },
  {
    key: "day",
    title: "Day",
    // Days keep their order in time, not by count.
    lines: linesOf(pictures, (p) => [p.day ?? ""], dayText).toSorted((a, b) =>
      a.key === "" ? 1 : b.key === "" ? -1 : a.key.localeCompare(b.key),
    ),
  },
  {
    key: "where",
    title: "Where",
    lines: linesOf(
      pictures,
      (p) => [p.where],
      (w) => WHERE_WORDS[w as Picture["where"]],
    ),
  },
];
