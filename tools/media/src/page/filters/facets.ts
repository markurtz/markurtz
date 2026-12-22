// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The filter's model: facets, each a group of values to pick from. Within a facet a picture
 * needs any one value picked (a date range, both ends); across facets it needs every facet. Each
 * value counts the pictures it would leave, given everything else picked, so a count never leads
 * to an empty view by surprise. The search words, tags and a pick of pictures narrow the same way.
 *
 * Some facets' values come from the album itself (its cameras, folders, tags and places): each
 * such facet tests any value, and {@link facetsFor} lists the values the album's pictures have.
 * The quick filters above the pictures are one more facet, which the Filter menu doesn't show.
 *
 * @module
 */

import type { AlbumId, Picture } from "../api.ts";
import { label } from "../model.ts";
import type { Filter } from "../store/store.ts";
import { hasTag, wordsOf } from "../store/media.ts";
import {
  type FilterContext,
  folderName,
  folderOf,
  type Issue,
  MISSING_ISSUES,
  needsAttention,
  PROBLEM_ISSUES,
  type Touched,
  typeOf,
} from "./attention.ts";
import {
  KINDS,
  kindOf,
  LOCATIONS,
  locationOf,
  SELECTIONS,
  selectionOf,
  SYNCS,
  syncOf,
  type Words,
} from "./states.ts";
import { HAS_PRINT, hasPrint, RANGES, rangeOf } from "./range.ts";

export type { FilterContext } from "./attention.ts";

/** One value of a facet. */
export interface FacetValue {
  readonly value: string;
  readonly name: string;
  /** What it means, in one line, or its full name when the list shows it short. */
  readonly help?: string;
}

/** A facet: its values and how a picture is tested against one. */
export interface Facet {
  readonly id: string;
  readonly name: string;
  /** A line under its name, where its values need one. */
  readonly help?: string;
  /** The heading it sits under in the Filter menu, with the facets beside it. */
  readonly heading?: string;
  readonly values: readonly FacetValue[];
  readonly test: (p: Picture, value: string, context: FilterContext) => boolean;
  /** Whether it needs the album checked: while it couldn't be, its values can't be picked. */
  readonly needsCheck?: boolean;
  /** Whether a picture needs every value picked (a range's two ends), not any one. */
  readonly every?: boolean;
  /** Whether its values come from the album's pictures, by {@link facetsFor}. */
  readonly found?: (p: Picture) => readonly FacetValue[];
  /** Left out of the Filter menu and its chips: the quick filters show it. */
  readonly quick?: boolean;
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

/** The kind of change, narrowing Sync's Pending and Blocked: its counts take in both. */
export const CHANGE_FACET: Facet = {
  ...groupFacet(
    "change",
    "Change",
    KINDS,
    (p, album, checked) => (checked ? kindOf(p, album) : undefined),
    true,
  ),
  help: "Counts Pending and Blocked pictures.",
};

/** A tag group's facts: the Who, What and Scene lists. */
const TAG_FACTS = ["who", "what", "scene"] as const;

/** The help line of a missing value that needs one. */
const MISSING_HELP: Readonly<Record<string, string>> = {
  release: "Shows a person with no model release.",
};

/** What a picture can be missing: what the site needs, then the tags. */
const MISSING: readonly (readonly [
  string,
  string,
  (p: Picture, context: FilterContext) => boolean,
])[] = [
  ...MISSING_ISSUES.map((i) => [i.id, i.name, i.test] as const),
  ...TAG_FACTS.map((t) => [t, label(t), (p: Picture) => p.facts[t].length === 0] as const),
];

/** The missing facet: pictures lacking a fact. */
export const MISSING_FACET: Facet = {
  id: "missing",
  name: "Missing",
  values: MISSING.map(([value, name]) => {
    const help = MISSING_HELP[value];
    return { value, name, ...(help ? { help } : {}) };
  }),
  test: (p, value, context) =>
    (MISSING.find(([v]) => v === value) as (typeof MISSING)[number])[2](p, context),
};

/** What waits for a look, by value. */
const REVIEW: readonly (readonly [string, string, string, keyof Touched])[] = [
  ["edits", "Unsaved edits", "Edits not yet saved to files.", "changed"],
  [
    "suggestions",
    "Suggestions",
    "Places, times or tags offered for you to accept or dismiss.",
    "suggestion",
  ],
  [
    "site-edits",
    "Site edits not in files",
    "Edited on the site, not yet in the files.",
    "siteEdit",
  ],
];

/** The to-review facet: unsaved edits, suggestions and site edits waiting. */
export const REVIEW_FACET: Facet = {
  id: "review",
  name: "To review",
  values: REVIEW.map(([value, name, help]) => ({ value, name, help })),
  test: (p, value, { touched }) => {
    const key = (REVIEW.find(([v]) => v === value) as (typeof REVIEW)[number])[3];
    return touched?.get(p.id)?.[key] === true;
  },
};

/** Each problem's one-line meaning. */
const PROBLEM_HELP: Readonly<Record<string, string | undefined>> = {
  "missing-on-site": "The site record names a file missing from storage.",
  duplicate: "Same pixels as another picture here.",
  disagree: "Its RAW sidecar and export don't match.",
  pair: "A RAW with no export, or an export with no RAW.",
};

/** The problems facet: files the site's storage lacks, that share pixels, disagree, or miss their pair. */
export const PROBLEM_FACET: Facet = {
  id: "problem",
  name: "Problems",
  values: PROBLEM_ISSUES.map((i) => ({
    value: i.id,
    name: i.name,
    ...(PROBLEM_HELP[i.id] ? { help: PROBLEM_HELP[i.id] as string } : {}),
  })),
  test: (p, value, context) =>
    (PROBLEM_ISSUES.find((i) => i.id === value) as Issue).test(p, context),
};

/** The heading the facets about the picture itself sit under. */
const ABOUT = "About the picture";

/** Each type of picture, in words. */
const TYPES: readonly (readonly [string, string])[] = [
  ["photo", "Photo"],
  ["film", "Film"],
  ["raw", "RAW only"],
  ["pdf", "PDF"],
  ["other", "Other file"],
];

/** The type facet: photo, film, RAW, PDF or another file. */
export const TYPE_FACET: Facet = {
  id: "type",
  name: "Type",
  heading: ABOUT,
  values: TYPES.map(([value, name]) => ({ value, name })),
  test: (p, value) => typeOf(p) === value,
};

/**
 * The file facet, facts about a photo's files rather than states: HDR or SDR, a print file beside
 * it, or HDR not kept.
 */
export const FILE_FACET: Facet = {
  id: "file",
  name: "File",
  heading: ABOUT,
  values: [...RANGES.slice(0, 2), HAS_PRINT, ...RANGES.slice(2)].map((r) => ({
    value: r.value,
    name: r.name,
    help: r.help,
  })),
  test: (p, value) => (value === HAS_PRINT.value ? hasPrint(p) : rangeOf(p) === value),
};

/** The rating facet: five stars down to one, and none. */
export const RATING_FACET: Facet = {
  id: "rating",
  name: "Rating",
  heading: ABOUT,
  values: [
    ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), name: "★".repeat(n) })),
    { value: "0", name: "No rating" },
  ],
  test: (p, value) => String(p.facts.rating ?? 0) === value,
};

/** A picture's camera, by name: its gear's when known, else what its files say. */
const cameraOf = (p: Picture): string | undefined =>
  p.stack?.gear?.find((g) => g.kind === "camera")?.name ?? p.stack?.camera;

/** The camera facet: the album's cameras. */
export const CAMERA_FACET: Facet = {
  id: "camera",
  name: "Camera",
  heading: ABOUT,
  values: [],
  test: (p, value) => cameraOf(p) === value,
  found: (p) => {
    const camera = cameraOf(p);
    return camera ? [{ value: camera, name: camera }] : [];
  },
};

/** The folder facet: the folders the album's pictures are in. */
export const FOLDER_FACET: Facet = {
  id: "folder",
  name: "Folder",
  heading: ABOUT,
  values: [],
  test: (p, value) => folderOf(p) === value,
  found: (p) => {
    const folder = folderOf(p);
    return folder ? [{ value: folder, name: folderName(folder), help: folder }] : [];
  },
};

/** How a date range's ends are kept among a facet's values. */
export const FROM = "from:";
export const TO = "to:";

/** The date facet: a range by hand, from a day, to a day, or both. */
export const DATE_FACET: Facet = {
  id: "date",
  name: "Date",
  heading: ABOUT,
  values: [],
  every: true,
  test: (p, value) => {
    if (!p.day) return false;
    if (value.startsWith(FROM)) return p.day >= value.slice(FROM.length);
    return p.day <= value.slice(TO.length);
  },
};

/** A tag group's facet: the tags the album's pictures have, each named by its last part. */
const tagFacet = (group: (typeof TAG_FACTS)[number]): Facet => ({
  id: group,
  name: label(group),
  heading: ABOUT,
  values: [],
  test: (p, value) => hasTag(p, `${group}|${value}`),
  found: (p) =>
    p.facts[group].map((t) => ({
      value: t,
      name: t.slice(t.lastIndexOf("|") + 1),
      help: t.replaceAll("|", " › "),
    })),
});

/** A picture's place in words: its town, state or country, then its country. */
const placeOf = (p: Picture): string | undefined => {
  // An empty town falls through to the state.
  const near = p.facts.town || p.facts.state;
  const country = p.facts.country;
  if (near && country) return `${near}, ${country}`;
  return near || country;
};

/** The place facet: the album's towns, by country. */
export const PLACE_FACET: Facet = {
  id: "place",
  name: "Place",
  heading: ABOUT,
  values: [],
  test: (p, value) => placeOf(p) === value,
  found: (p) => {
    const place = placeOf(p);
    return place ? [{ value: place, name: place }] : [];
  },
};

/** The quick filters, each one click above the pictures; none picked is All. */
export const QUICK: readonly (FacetValue & {
  readonly test: (p: Picture, context: FilterContext) => boolean;
  /** Its name in a narrow middle, where the full names don't fit one line. */
  readonly short?: string;
})[] = [
  {
    value: "attention",
    name: "Needs attention",
    short: "Attention",
    help: "Blocked, or missing something the site needs.",
    test: needsAttention,
  },
  {
    value: "edits",
    name: "Unsaved edits",
    short: "Edits",
    help: "Edits not yet saved to files.",
    test: (p, { touched }) => touched?.get(p.id)?.changed === true,
  },
  {
    value: "suggestions",
    name: "Suggestions",
    help: "Suggested places, times and tags to accept or dismiss.",
    test: (p, { touched }) => touched?.get(p.id)?.suggestion === true,
  },
  {
    value: "next",
    name: "Changes at next Sync",
    short: "Next Sync",
    help: "What the next Sync adds, updates or removes.",
    test: (p, { album, checked }) => syncOf(p, album, checked) === "pending",
  },
];

/** The quick filters' facet. */
export const QUICK_FACET: Facet = {
  id: "quick",
  name: "Show",
  quick: true,
  values: QUICK,
  test: (p, value, context) =>
    (QUICK.find((q) => q.value === value) as (typeof QUICK)[number]).test(p, context),
};

/** Every facet, in the order the filter shows them. */
export const FACETS: readonly Facet[] = [
  QUICK_FACET,
  LOCATION_FACET,
  SELECTION_FACET,
  SYNC_FACET,
  CHANGE_FACET,
  MISSING_FACET,
  REVIEW_FACET,
  PROBLEM_FACET,
  TYPE_FACET,
  FILE_FACET,
  RATING_FACET,
  CAMERA_FACET,
  FOLDER_FACET,
  DATE_FACET,
  ...TAG_FACTS.map(tagFacet),
  PLACE_FACET,
];

/**
 * The facets with the values the album's pictures have, for those that find theirs: each value
 * once, in name order.
 */
export const facetsFor = (
  pictures: readonly Picture[],
  facets: readonly Facet[] = FACETS,
): Facet[] =>
  facets.map((f) => {
    const { found } = f;
    if (!found) return f;
    const values = new Map<string, FacetValue>();
    for (const p of pictures) for (const v of found(p)) values.set(v.value, v);
    return {
      ...f,
      values: [...values.values()].toSorted((a, b) => a.name.localeCompare(b.name)),
    };
  });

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
    if (f.id === skip || !picked.length) return true;
    const test = (v: string): boolean => f.test(p, v, context);
    return f.every ? picked.every(test) : picked.some(test);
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
 * How many pictures each value would leave: those passing everything else picked (every other
 * facet, the words, tags and pick) that have the value. A facet's `""` counts them all.
 *
 * @param facets The facets to count, of {@link FACETS}: every facet still filters what is counted.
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
      const rest = base.filter((p) => passesFacets(p, filter, context, FACETS, f.id));
      return [
        f.id,
        Object.fromEntries([
          ["", rest.length],
          ...f.values.map((v) => [v.value, rest.filter((p) => f.test(p, v.value, context)).length]),
        ]),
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
  /** Its full name, when the chip shows it short, such as a tag's path. */
  readonly full?: string;
}

/** A day as a date range's chip shows it, such as "Jan 10, 2026". */
const dayWords = (day: string): string =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

/** Every value a filter has picked, in the facets' order; the quick filters have none. */
export const pickedOf = (filter: Filter, facets: readonly Facet[] = FACETS): Picked[] =>
  facets.flatMap((f) =>
    f.quick
      ? []
      : (filter.values[f.id] ?? []).flatMap((value): Picked[] => {
          if (f.id === DATE_FACET.id) {
            const from = value.startsWith(FROM);
            const day = value.slice(from ? FROM.length : TO.length);
            return [{ facet: f.id, value, name: `${from ? "From" : "To"} ${dayWords(day)}` }];
          }
          const v = f.values.find((x) => x.value === value);
          // A value the album's pictures don't have now still shows; a fixed list's unknown doesn't.
          if (!v && !f.found) return [];
          const name = `${f.name}: ${v?.name ?? value}`;
          return [
            {
              facet: f.id,
              value,
              name,
              ...(v?.help && f.found ? { full: `${f.name}: ${v.help}` } : {}),
            },
          ];
        }),
  );

/** Whether a filter narrows anything. */
export const isFiltered = (filter: Filter): boolean =>
  filter.words.trim() !== "" ||
  filter.tags.length > 0 ||
  filter.only.length > 0 ||
  Object.values(filter.values).some((v) => v.length > 0);
