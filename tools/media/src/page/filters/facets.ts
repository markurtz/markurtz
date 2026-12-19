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
import {
  KINDS,
  kindOf,
  LOCATIONS,
  locationOf,
  missingOnSite,
  SELECTIONS,
  selectionOf,
  SYNCS,
  syncOf,
  type Words,
} from "./states.ts";

/** One value of a facet. */
export interface FacetValue {
  readonly value: string;
  readonly name: string;
  /** What it means, in one line. */
  readonly help?: string;
}

/** What a facet's test knows besides the picture. */
export interface FilterContext {
  readonly album: AlbumId | undefined;
  /** Whether the album's files were checked against it; Selection and Sync need it. */
  readonly checked?: boolean;
}

/** A facet: its values and how a picture is tested against one. */
export interface Facet {
  readonly id: string;
  readonly name: string;
  readonly values: readonly FacetValue[];
  readonly test: (p: Picture, value: string, context: FilterContext) => boolean;
  /** Whether it needs the album checked: while it couldn't be, its values can't be picked. */
  readonly needsCheck?: boolean;
}

/** A facet over one group of values, each picture having exactly one. */
const groupFacet = <T extends string>(
  id: string,
  name: string,
  words: readonly Words<T>[],
  of: (p: Picture, album: AlbumId | undefined, checked: boolean) => T | undefined,
  needsCheck = false,
): Facet => ({
  id,
  name,
  values: words.map((w) => ({ value: w.value, name: w.name, help: w.help })),
  test: (p, value, { album, checked = true }) => of(p, album, checked) === value,
  ...(needsCheck ? { needsCheck } : {}),
});

/** Where a picture is. */
export const LOCATION_FACET = groupFacet("location", "Location", LOCATIONS, (p) => locationOf(p));

/** Whether the album takes it. */
export const SELECTION_FACET = groupFacet("selection", "Selection", SELECTIONS, selectionOf, true);

/** What the next Sync does with it. */
export const SYNC_FACET = groupFacet("sync", "Sync", SYNCS, syncOf, true);

/** The kind of change, narrowing Sync's Pending and Blocked. */
export const CHANGE_FACET = groupFacet(
  "change",
  "Change",
  KINDS,
  (p, album, checked) => (checked ? kindOf(p, album) : undefined),
  true,
);

/** What is wrong with a picture, with how to tell. */
const PROBLEMS: readonly (readonly [string, string, (p: Picture, a?: AlbumId) => boolean])[] = [
  ["missing-on-site", "Missing on the site's storage", (p, album) => missingOnSite(p, album)],
];

/** The problems facet. */
export const PROBLEM_FACET: Facet = {
  id: "problem",
  name: "Problems",
  values: PROBLEMS.map(([value, name]) => ({ value, name })),
  test: (p, value, { album }) =>
    (PROBLEMS.find(([v]) => v === value) as (typeof PROBLEMS)[number])[2](p, album),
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
export const FACETS: readonly Facet[] = [
  LOCATION_FACET,
  SELECTION_FACET,
  SYNC_FACET,
  CHANGE_FACET,
  MISSING_FACET,
  PROBLEM_FACET,
];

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
    // While the album couldn't be checked, what was picked of its values waits.
    if (f.needsCheck && context.checked === false) return true;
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
  /** Its facet and name, such as "Sync: Pending". */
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
