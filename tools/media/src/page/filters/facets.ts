// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The filter's model: facets, each a group of values to pick from. Within a facet a picture
 * needs any one value picked; across facets it needs every facet. Each value counts the pictures
 * it would leave, given everything else picked, so a count never leads to an empty view by
 * surprise. The search words, tags and a pick of pictures narrow the same way.
 *
 * @module
 */

import type { AlbumId, Picture } from "../api.ts";
import type { Filter } from "../store/store.ts";
import { hasTag, wordsOf } from "../store/media.ts";
import { type State, STATE_GROUPS, stateOf } from "./states.ts";

/** One value of a facet. */
export interface FacetValue {
  readonly value: string;
  readonly name: string;
  /** What it means, in one line. */
  readonly help?: string;
  /** The heading it sits under, inside its facet. */
  readonly section?: string;
}

/** What a facet's test knows besides the picture. */
export interface FilterContext {
  readonly album: AlbumId | undefined;
}

/** A facet: its values and how a picture is tested against one. */
export interface Facet {
  readonly id: string;
  readonly name: string;
  readonly values: readonly FacetValue[];
  readonly test: (p: Picture, value: string, context: FilterContext) => boolean;
}

/** The state facet: the nine states, in their three groups. */
export const STATE_FACET: Facet = {
  id: "state",
  name: "State",
  values: STATE_GROUPS.flatMap((g) =>
    g.states.map((s) => ({ value: s.state, name: s.name, help: s.meaning, section: g.name })),
  ),
  test: (p, value, { album }) => stateOf(p, album) === (value as State),
};

/** What a picture can be missing, with how to tell. */
const MISSING: readonly (readonly [string, string, (p: Picture) => boolean])[] = [
  ["alt", "Alt text", (p) => !p.facts.alt],
  ["place", "Place", (p) => p.facts.lat === undefined || p.facts.lon === undefined],
  ["zone", "Time zone", (p) => !p.facts.zone],
  ["taken", "Capture time", (p) => !p.facts.taken],
];

/** The missing facet: pictures lacking a fact. */
export const MISSING_FACET: Facet = {
  id: "missing",
  name: "Missing",
  values: MISSING.map(([value, name]) => ({ value, name })),
  test: (p, value) => (MISSING.find(([v]) => v === value) as (typeof MISSING)[number])[2](p),
};

/** Every facet, in the order the filter shows them. */
export const FACETS: readonly Facet[] = [STATE_FACET, MISSING_FACET];

/** Whether a picture passes the search words, tags and pick of a filter. */
export const passesBase = (p: Picture, filter: Filter): boolean => {
  if (filter.only.length && !filter.only.includes(p.id)) return false;
  if (!filter.tags.every((t) => hasTag(p, t))) return false;
  const words = filter.words.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = wordsOf(p);
  return words.every((w) => text.includes(w));
};

/** Whether a picture passes every facet's values picked, but the one `skip` names. */
export const passesFacets = (
  p: Picture,
  filter: Filter,
  context: FilterContext,
  facets: readonly Facet[] = FACETS,
  skip?: string,
): boolean =>
  facets.every((f) => {
    const picked = filter.values[f.id] ?? [];
    return f.id === skip || !picked.length || picked.some((v) => f.test(p, v, context));
  });

/** Whether a picture passes a whole filter. */
export const passes = (
  p: Picture,
  filter: Filter,
  context: FilterContext,
  facets: readonly Facet[] = FACETS,
): boolean => passesBase(p, filter) && passesFacets(p, filter, context, facets);

/** How many pictures each value of each facet would leave, by facet and value. */
export type Counts = Readonly<Record<string, Readonly<Record<string, number>>>>;

/**
 * How many pictures each value would leave: those passing everything else picked (the other
 * facets, the words, tags and pick) that have the value.
 */
export const countsOf = (
  pictures: readonly Picture[],
  filter: Filter,
  context: FilterContext,
  facets: readonly Facet[] = FACETS,
): Counts => {
  const base = pictures.filter((p) => passesBase(p, filter));
  return Object.fromEntries(
    facets.map((f) => {
      const rest = base.filter((p) => passesFacets(p, filter, context, facets, f.id));
      return [
        f.id,
        Object.fromEntries(
          f.values.map((v) => [v.value, rest.filter((p) => f.test(p, v.value, context)).length]),
        ),
      ];
    }),
  );
};

/** One value picked, as its chip shows it. */
export interface Picked {
  readonly facet: string;
  readonly value: string;
  /** Its facet and name, such as "State: New". */
  readonly name: string;
}

/** Every value a filter has picked, in the facets' order. */
export const pickedOf = (filter: Filter, facets: readonly Facet[] = FACETS): Picked[] =>
  facets.flatMap((f) =>
    (filter.values[f.id] ?? []).flatMap((value) => {
      const v = f.values.find((x) => x.value === value);
      return v ? [{ facet: f.id, value, name: `${f.name}: ${v.name}` }] : [];
    }),
  );

/** Whether a filter narrows anything. */
export const isFiltered = (filter: Filter): boolean =>
  filter.words.trim() !== "" ||
  filter.tags.length > 0 ||
  filter.only.length > 0 ||
  Object.values(filter.values).some((v) => v.length > 0);
