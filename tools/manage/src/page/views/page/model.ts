// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Page view's model: the album's pictures as the page shows them (compose()'s items), the
 * filter's choices with their counts, the rules a filter or a selection makes, and the words the
 * view shows for days, sections, rules and what needs a look (a section that takes nothing, a
 * block whose picture is gone).
 *
 * @module
 */

import {
  type ComposeItem,
  FACETS,
  type Facet,
  type Filters,
  passes,
  sectionOf,
  valuesOf,
} from "@markurtz/page-format/compose";
import type { At, Block, ItemRef, Rule } from "@markurtz/page-format/schema";
import type { Picture } from "../../api.ts";
import type { Editable } from "../../../app/page/edits.ts";
import { typeOf } from "../../filters/attention.ts";
import { dayText } from "../../model.ts";
import { nameOf, wordsOf } from "../../store/media.ts";

/** The album's pictures as its page shows them, and the way back from each to its picture. */
export interface PageItems {
  /** The pictures and films the page shows after the next Sync, oldest first. */
  readonly items: readonly ComposeItem[];
  /** Each item's picture, by its id. */
  readonly pictures: ReadonlyMap<ItemRef, Picture>;
  /** Pictures the page names that leave it at the next Sync, by their number or id. */
  readonly leaving: ReadonlySet<ItemRef>;
  /** A client gallery's parts of the day, in order: its rail's rows. */
  readonly parts?: readonly string[];
}

/** Whether an id is a picture's place on the site: its number in the record, or a photo's id. */
export const onSite = (ref: ItemRef): boolean => typeof ref === "string" || ref > 0;

/** A capture time as compose() reads it: `YYYY-MM-DDTHH:MM:SS`. */
const takenOf = (taken: string | undefined): string | undefined =>
  taken ? taken.slice(0, 19).replace(" ", "T") : undefined;

/**
 * The pictures and films the page will show: those on the site, by their number (a client
 * gallery's photos by their id), and those the next Sync sends, each by a number of its own below
 * zero until it has one. Drafts, files of other kinds, pictures that leave and pictures that
 * don't go are left out.
 */
export const pageItems = (pictures: readonly Picture[], gallery: boolean): PageItems => {
  const items: ComposeItem[] = [];
  const byId = new Map<ItemRef, Picture>();
  const leaving = new Set<ItemRef>();
  let next = -1;
  for (const p of pictures) {
    const type = typeOf(p);
    if (type !== "photo" && type !== "film") continue;
    const entry = p.cloud?.ref.entry;
    const site = entry === undefined ? undefined : gallery ? entry : Number(entry);
    if (p.mark === "leaving") {
      if (site !== undefined) leaving.add(site);
      continue;
    }
    if (p.cloud?.draft || (site === undefined && p.mark !== "new")) continue;
    const id = site ?? next--;
    const { facts } = p;
    items.push({
      id,
      kind: type,
      taken: takenOf(facts.taken),
      name: facts.title ?? nameOf(p),
      place: { town: facts.town, state: facts.state, country: facts.country },
      who: facts.who,
      what: facts.what,
      scene: facts.scene,
      portrait: (p.height ?? 0) > (p.width ?? 0),
      text: wordsOf(p),
    });
    byId.set(id, p);
  }
  if (!gallery) return { items, pictures: byId, leaving };
  // A client gallery's rail runs by part of the day: each photo's top-level Scene, in the order
  // the parts first come; a photo with no Scene stays in the part before it.
  const parts: string[] = [];
  let part: string | undefined;
  const parted: ComposeItem[] = [];
  for (const item of items.toSorted((a, b) => (a.taken ?? "").localeCompare(b.taken ?? ""))) {
    part = item.scene?.[0]?.split("|")[0] ?? part;
    if (part !== undefined && !parts.includes(part)) parts.push(part);
    parted.push(part === undefined ? item : Object.assign(item, { part }));
  }
  return { items: parted, pictures: byId, leaving, parts };
};

/** Each facet's name in the Filter menu, as the site's toolbar has them. */
export const FACET_NAMES: Readonly<Record<Facet, string>> = {
  who: "Who",
  what: "What",
  scene: "Scene",
  place: "Place",
  kind: "Photo or film",
};

/** A value of the filter as it shows: a tag's last level, a kind in words. */
export const valueWords = (facet: Facet, value: string): string =>
  facet === "kind"
    ? value === "film"
      ? "Films"
      : "Photos"
    : value.slice(value.lastIndexOf("|") + 1);

/** One choice of a facet: its value, how many it would show, and whether it is on. */
export interface Choice {
  readonly value: string;
  readonly count: number;
  readonly on: boolean;
}

/**
 * Each facet's choices: every value the items have, with how many items it would show given the
 * other facets' choices and the search, in A to Z order.
 */
export const choicesOf = (
  items: readonly ComposeItem[],
  filters: Filters,
  words: string,
): Record<Facet, Choice[]> => {
  const out = {} as Record<Facet, Choice[]>;
  for (const facet of FACETS) {
    const others = { ...filters, [facet]: [] };
    const counts = new Map<string, number>();
    for (const item of items) {
      if (!passes(item, others, words)) continue;
      for (const v of new Set(valuesOf(item, facet))) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    for (const v of filters[facet] ?? []) if (!counts.has(v)) counts.set(v, 0);
    out[facet] = [...counts]
      .map(([value, count]) => ({ value, count, on: (filters[facet] ?? []).includes(value) }))
      .toSorted((a, b) => a.value.localeCompare(b.value, "en", { numeric: true }));
  }
  return out;
};

/** Whether any facet has a choice on. */
export const anyOn = (filters: Filters): boolean =>
  FACETS.some((f) => (filters[f] ?? []).length > 0);

/**
 * The rule a section takes from the filter: its Who, What and Scene, places, and photo or film
 * when only one of them is on. Undefined when nothing is on.
 */
export const ruleOfFilters = (filters: Filters): Rule | undefined => {
  const list = (f: Facet) => (filters[f]?.length ? [...(filters[f] ?? [])] : undefined);
  const kinds = filters.kind ?? [];
  const rule = {
    ...(list("who") && { who: list("who") }),
    ...(list("what") && { what: list("what") }),
    ...(list("scene") && { scene: list("scene") }),
    ...(list("place") && { places: list("place") }),
    ...(kinds.length === 1 && { kind: kinds[0] as "photo" | "film" }),
  } as Rule;
  return Object.keys(rule).length ? rule : undefined;
};

/** A local time as a short date and time: "Dec 24, 09:25". */
const timeWords = (time: string): string => {
  const day = time.slice(0, 10);
  const date = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return time.length > 10 ? `${date}, ${time.slice(11, 16)}` : date;
};

/** A rule's tags of one kind in words: "What: Ice, Penguins". */
const tags = (name: string, list: readonly string[] | undefined): string[] =>
  list ? [`${name}: ${list.map((v) => v.slice(v.lastIndexOf("|") + 1)).join(", ")}`] : [];

/** A rule in words, part by part: "What: Ice · From Dec 24". */
export const ruleWords = (rule: Rule | undefined): string => {
  if (!rule) return "Holds what is written into it";
  return [
    ...(rule.from && rule.to
      ? [`${timeWords(rule.from)} to ${timeWords(rule.to)}`]
      : rule.from
        ? [`From ${timeWords(rule.from)}`]
        : rule.to
          ? [`Up to ${timeWords(rule.to)}`]
          : []),
    ...tags("Who", rule.who),
    ...tags("What", rule.what),
    ...tags("Scene", rule.scene),
    ...tags("Place", rule.places),
    ...tags("Camera", rule.camera),
    ...(rule.kind ? [rule.kind === "film" ? "Films" : "Photos"] : []),
    ...(rule.items
      ? [`${rule.items.length} ${rule.items.length === 1 ? "picture" : "pictures"} picked`]
      : []),
  ].join(" · ");
};

/** A day row's name and date: "Day 4", "Sat, Dec 28, 2024". */
export const dayWords = (
  day: number,
  first: ComposeItem | undefined,
): { readonly name: string; readonly date: string } => ({
  name: `Day ${day}`,
  date: first?.taken ? dayText(first.taken.slice(0, 10)) : "",
});

/** A rail group's day, if it is a day. */
const dayOf = (g: unknown): number | undefined =>
  g && typeof g === "object" && "day" in g ? (g as { day: number }).day : undefined;

/** A section's span on the rail: "Day 4", "Days 4–5". */
export const spanWords = (
  span: { readonly first: unknown; readonly last: unknown } | null,
): string => {
  const a = dayOf(span?.first);
  const b = dayOf(span?.last);
  if (a === undefined) return "";
  return b === undefined || b === a ? `Day ${a}` : `Days ${a}–${b}`;
};

/** A block that has nothing to sit by on the page, and why. */
export interface Loose {
  readonly block: Block;
  readonly why: string;
}

/**
 * The blocks tied to a picture the page doesn't show: one that leaves at the next Sync, or one
 * that isn't there.
 */
export const looseBlocks = (layout: Editable, page: PageItems): Loose[] =>
  layout.blocks.flatMap((block) => {
    const at = block.at;
    const ref = at && ("before" in at ? at.before : "after" in at ? at.after : undefined);
    if (ref === undefined || page.pictures.has(ref)) return [];
    const name = typeof ref === "number" ? `file ${ref}` : "its photo";
    return [
      {
        block,
        why: page.leaving.has(ref)
          ? `It sits by ${name}, which leaves at the next Sync.`
          : `It sits by ${name}, which the page doesn't have.`,
      },
    ];
  });

/** A block's kind in words. */
export const BLOCK_NAMES: Readonly<Record<Block["type"], string>> = {
  text: "Text",
  note: "Note",
  place: "Place",
  media: "Pictures",
  cards: "Cards",
  gear: "Gear",
  cook: "Recipe card",
};

/** A block's words, cut short, for lists and titles. */
export const blockWords = (block: Block): string => {
  const words =
    block.type === "text" || block.type === "note"
      ? block.text
      : block.type === "media"
        ? `${block.items.length} pictures`
        : block.type === "place"
          ? placeWords(block.places)
          : block.type === "cards"
            ? (block.from ?? `${block.pick?.length ?? 0} picked`)
            : block.type === "gear"
              ? block.name
              : block.file;
  const line = words.replaceAll(/\s+/g, " ").trim();
  return line.length > 48 ? `${line.slice(0, 47)}…` : line;
};

/** Where a place block's places come from, in words. */
export const placeWords = (places: Extract<Block, { type: "place" }>["places"]): string =>
  places === "page"
    ? "Every place of the page"
    : places === "nearby"
      ? "The places nearby"
      : Array.isArray(places)
        ? places.map((p) => p.name).join(" → ")
        : `The places of section "${places.section}"`;

/** One place a place block shows: a town, with its country when that says more. */
export interface BlockPlace {
  readonly name: string;
  readonly country?: string | undefined;
}

/** Each town the items were taken in, once, in time order, as the site lists them. */
const townsOf = (items: readonly ComposeItem[]): BlockPlace[] => {
  const seen = new Map<string, BlockPlace>();
  const timed = items.toSorted((a, b) => (a.taken ?? "\uffff").localeCompare(b.taken ?? "\uffff"));
  for (const i of timed) {
    const name = i.place?.town ?? i.place?.state ?? i.place?.country;
    if (!name) continue;
    const key = `${name}\u0000${i.place?.country ?? ""}`;
    if (!seen.has(key))
      seen.set(key, { name, ...(i.place?.country !== name && { country: i.place?.country }) });
  }
  return [...seen.values()];
};

/**
 * The places a place block shows, as the site works them out: the whole page's, one section's,
 * the pictures' around it, or those named by hand.
 *
 * @param near The pictures in the block's row, for the places nearby.
 */
export const blockPlaces = (
  block: Extract<Block, { type: "place" }>,
  layout: Editable,
  items: readonly ComposeItem[],
  near: readonly ComposeItem[],
): BlockPlace[] => {
  const { places } = block;
  if (Array.isArray(places))
    return places.map((p) => ({ name: p.name, ...(p.country && { country: p.country }) }));
  if (places === "page") return townsOf(items);
  if (places === "nearby") return townsOf(near);
  const owner = sectionOf(layout.sections, items);
  return townsOf(items.filter((i) => owner.get(i.id) === places.section));
};

/** A place block's places in a line: "Ushuaia, Argentina · Paradise Harbor", or a route. */
export const placesLine = (places: readonly BlockPlace[], route: boolean): string =>
  route
    ? places.map((p) => p.name).join(" → ")
    : places.map((p) => (p.country ? `${p.name}, ${p.country}` : p.name)).join(" · ");

/** A place block's looks, in words, in the order offered. */
export const LOOK_NAMES = {
  line: "Line",
  "route-line": "Route line",
  "map-card": "Map card",
  "route-map": "Route map",
  "text-card": "Text card",
} as const;

/** Each kind of page's top by default. */
export const DEFAULT_LAYOUT = {
  album: "behind",
  project: "side",
  recipe: "behind",
  post: "behind",
  gallery: "behind",
} as const;

/** A picture's name as a page edit's title names it: its file's number, or its name. */
export const refWords = (ref: ItemRef, pictures: ReadonlyMap<ItemRef, Picture>): string => {
  const p = pictures.get(ref);
  const name = p ? nameOf(p) : String(ref);
  return typeof ref === "number" && ref > 0 ? `file ${ref} (${name})` : name;
};

/** Where a block sits, in words, for an edit's title. */
export const atWords = (at: At, names: (ref: ItemRef) => string): string =>
  "before" in at
    ? `before ${names(at.before)}`
    : "after" in at
      ? `after ${names(at.after)}`
      : "start" in at
        ? `at the start of section ${at.start}`
        : "end" in at
          ? `at the end of section ${at.end}`
          : `at ${at.time.replace("T", " ")}`;
