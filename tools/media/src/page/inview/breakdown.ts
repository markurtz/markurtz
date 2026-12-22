// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the pictures in view hold, counted: each Who, What and Scene tag, place, camera and day.
 * A picture counts under each of its tags, so Who, What and Scene lines can add up to more than
 * the pictures. Every line keeps its pictures' ids, so a click selects them.
 *
 * @module
 */

import type { Picture } from "../api.ts";
import { dayText } from "../model.ts";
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

/**
 * Lines from a grouping of pictures, most pictures first, and the pictures with none (the empty
 * key) last; ties keep the order they came.
 */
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
    .toSorted((a, b) =>
      (a.key === "") === (b.key === "") ? b.ids.length - a.ids.length : a.key === "" ? 1 : -1,
    );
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

/** The breakdown of the pictures in view: Who, What, Scene, place, camera and day. */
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
];
