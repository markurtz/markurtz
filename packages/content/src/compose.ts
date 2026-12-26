// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One page laid out for one view: which pictures, films, sections and blocks show, in which rows
 * and in what order. The site's build, the browser (the toolbar and the client portal) and the
 * Site manager's preview all lay pages out with {@link compose}, so they agree.
 *
 * A page laid out by time shows rows on a rail: one per day (an album, a project) or per part of
 * the day (a client gallery), and one per section, placed by what it holds. A section's pictures
 * leave their days. A block sits beside the picture it is tied to, at the start or end of its
 * section, or among the pictures by time. Sorted A to Z, a page is one flat grid of pictures and
 * films. A page laid out as written shows its blocks in order, its sections in order.
 *
 * compose() only arranges: what each row and block says is the caller's to write.
 *
 * @module
 */

import { allLevels } from "@markurtz/media-contract/tags";
import { firstDay, lastDay } from "./dates.ts";
import type {
  At,
  Block,
  ItemRef,
  Look,
  MediaKind,
  PageLayout,
  Rule,
  Section,
  Width,
} from "./schema.ts";

/** One picture or film as compose() needs it. */
export interface ComposeItem {
  /** Its number in the media record, or a client photo's id. */
  readonly id: ItemRef;
  readonly kind: MediaKind;
  /** When it was taken, as local time, with or without its offset. */
  readonly taken?: string | undefined;
  /** Its name for the A to Z sort: its title, else its file's name. */
  readonly name?: string | undefined;
  /** Where it was taken, at town level or by a named place. */
  readonly place?:
    | {
        readonly name?: string | undefined;
        readonly town?: string | undefined;
        readonly state?: string | undefined;
        readonly country?: string | undefined;
      }
    | undefined;
  readonly who?: readonly string[] | undefined;
  readonly what?: readonly string[] | undefined;
  readonly scene?: readonly string[] | undefined;
  readonly camera?: string | undefined;
  /** How wide it shows: 1 (the default), 2 or 3 columns. */
  readonly priority?: Width | undefined;
  /** Taller than wide: at most two columns. */
  readonly portrait?: boolean | undefined;
  /** Its row on a rail grouped by part (a client gallery's part of the day), by id. */
  readonly part?: string | undefined;
  /** Its words for search, in lower case. */
  readonly text?: string | undefined;
}

/** The sorts a page can show. */
export const SORTS = ["oldest", "newest", "az"] as const;

/** Oldest first (the default), newest first, or A to Z. */
export type Sort = (typeof SORTS)[number];

/** What the Filter menu narrows by. */
export const FACETS = ["who", "what", "scene", "place", "kind"] as const;

/** One of the Filter menu's facets. */
export type Facet = (typeof FACETS)[number];

/** What is switched on, by facet: values in one facet widen, facets narrow. */
export type Filters = Partial<Record<Facet, readonly string[]>>;

/** The view to lay out. */
export interface View {
  /** The open tab: the timeline (the default) or the map. */
  readonly tab?: "timeline" | "map";
  readonly sort?: Sort;
  readonly filters?: Filters;
  /** The search box's words. */
  readonly words?: string;
  /** How the rail groups: by day (the default), or by part of the day, in this order. */
  readonly rail?: { readonly parts: readonly string[] } | "day";
  /**
   * Only these, by id: what a filter of the caller's own leaves, such as a client gallery's
   * deliveries. Counted like a filter: an item it leaves out doesn't show.
   */
  readonly only?: ReadonlySet<ItemRef>;
}

/** One cell of a row's grid. */
export type Cell =
  | { readonly kind: "item"; readonly item: ComposeItem; readonly width: Width }
  | { readonly kind: "block"; readonly block: Block; readonly width: Width };

/** What a rail row stands for: a day (numbered from the page's first), a part, or neither. */
export type Group = { readonly day: number } | { readonly part: string } | null;

/** One row of the laid-out page. */
export type Row =
  | {
      readonly kind: "group";
      /** Its id, also its stop on the jump line: `day-4`, `part-<id>`, `lead` or `rest`. */
      readonly id: string;
      readonly group: Group;
      readonly cells: readonly Cell[];
    }
  | {
      readonly kind: "section";
      readonly id: string;
      readonly section: Section;
      /** The days or parts it holds pictures from, first and last; none in a written page. */
      readonly span: { readonly first: Group; readonly last: Group } | null;
      readonly cells: readonly Cell[];
    };

/** A page laid out for one view. */
export interface Composed {
  /** The rows, in order; none on the map. */
  readonly rows: readonly Row[];
  /** The pictures and films the filters and search leave, in the view's order. */
  readonly items: readonly ComposeItem[];
  /** How many of them show, of how many the page has: "n of N". */
  readonly shown: number;
  readonly total: number;
  /** One flat grid of pictures and films: no rail, sections or blocks. */
  readonly flat: boolean;
}

/** A capture time as local wall time, `YYYY-MM-DDTHH:MM:SS`, its offset dropped. */
export const wallTime = (taken: string): string => {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?/.exec(taken);
  return m ? `${m[1]}${m[2] ?? ":00"}` : taken;
};

/** A local day `YYYY-MM-DD` as a count of days. */
const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** The values an item has for a facet, every level of a tag path included. */
export const valuesOf = (item: ComposeItem, facet: Facet): string[] => {
  if (facet === "kind") return [item.kind];
  if (facet === "place")
    return [item.place?.name, item.place?.town, item.place?.state, item.place?.country].filter(
      (v): v is string => v !== undefined,
    );
  return allLevels(item[facet]);
};

/** Whether an item passes the filters and the search. */
export const passes = (item: ComposeItem, filters: Filters = {}, words = ""): boolean => {
  const on = FACETS.every((facet) => {
    const want = filters[facet] ?? [];
    return want.length === 0 || valuesOf(item, facet).some((v) => want.includes(v));
  });
  const search = words.trim().toLowerCase();
  return (
    on &&
    (search === "" || search.split(/\s+/).every((w) => (item.text ?? "").toLowerCase().includes(w)))
  );
};

/** The start of a rule's `from` and the end of its `to`, as wall times. */
const bounds = (rule: Rule): { from?: string; to?: string } => ({
  ...(rule.from !== undefined && {
    from: rule.from.includes("T") ? wallTime(rule.from) : `${firstDay(rule.from)}T00:00:00`,
  }),
  ...(rule.to !== undefined && {
    to: rule.to.includes("T") ? wallTime(rule.to) : `${lastDay(rule.to)}T23:59:59`,
  }),
});

/** Whether a rule's list is left out, or has one of the values. */
const anyOf = (want: readonly string[] | undefined, have: readonly string[]): boolean =>
  want === undefined || have.some((v) => want.includes(v));

/**
 * Whether a section's rule takes an item: one it picks by hand (`items`), or one every other part
 * it gives matches. A rule of hand picks alone takes those only.
 */
export const ruleMatches = (rule: Rule, item: ComposeItem): boolean => {
  if (rule.items?.includes(item.id)) return true;
  const { items: _, ...parts } = rule;
  if (Object.keys(parts).length === 0) return false;
  const { from, to } = bounds(rule);
  if (from !== undefined || to !== undefined) {
    if (!item.taken) return false;
    const at = wallTime(item.taken);
    if ((from !== undefined && at < from) || (to !== undefined && at > to)) return false;
  }
  return (
    anyOf(rule.places, valuesOf(item, "place")) &&
    anyOf(rule.who, valuesOf(item, "who")) &&
    anyOf(rule.what, valuesOf(item, "what")) &&
    anyOf(rule.scene, valuesOf(item, "scene")) &&
    anyOf(rule.camera, item.camera ? [item.camera] : []) &&
    (rule.kind === undefined || rule.kind === item.kind)
  );
};

/**
 * Which section each item goes to: the first whose rule takes it, by section id. Items no
 * section takes are left out.
 */
export const sectionOf = (
  sections: readonly Section[],
  items: readonly ComposeItem[],
): Map<ItemRef, string> => {
  const out = new Map<ItemRef, string>();
  for (const item of items) {
    const s = sections.find((sec) => sec.rule && ruleMatches(sec.rule, item));
    if (s) out.set(item.id, s.id);
  }
  return out;
};

/** An item's time by the clock where it was taken; one with none sorts last. */
const clockOf = (i: ComposeItem): string => (i.taken ? wallTime(i.taken) : "\uffff");

/**
 * The pictures and films a place block reads its places from, in the order they were taken, so
 * two or more places read as a route. None for a block that names its own places.
 *
 * @param block The block.
 * @param sections Its page's sections, for one section's places.
 * @param items Every picture and film of the page.
 * @param near Those in the block's row, for `nearby`.
 */
export const placeItems = <I extends ComposeItem>(
  block: Extract<Block, { type: "place" }>,
  sections: readonly Section[],
  items: readonly I[],
  near: readonly I[] = items,
): I[] => {
  const { places } = block;
  if (Array.isArray(places)) return [];
  const owner = typeof places === "object" ? sectionOf(sections, items) : undefined;
  const from =
    places === "page"
      ? items
      : places === "nearby"
        ? near
        : items.filter((i) => owner?.get(i.id) === (places as { section: string }).section);
  return from.toSorted((a, b) => (clockOf(a) < clockOf(b) ? -1 : clockOf(a) > clockOf(b) ? 1 : 0));
};

/** What a place block's look shows: its places as a route, and a small map of them. */
export const placeLook = (look: Look): { readonly route: boolean; readonly map: boolean } => ({
  route: look === "route-line" || look === "route-map",
  map: look === "map-card" || look === "route-map",
});

/**
 * The sections whose rules take no item at all, which the Site manager flags. Only a page laid out
 * by time has rules.
 */
export const unmatched = (layout: PageLayout, items: readonly ComposeItem[]): string[] => {
  if (layout.flow === "written") return [];
  const used = new Set(sectionOf(layout.sections, items).values());
  return layout.sections.filter((s) => !used.has(s.id)).map((s) => s.id);
};

/** An item's width: its priority, at most two columns when portrait. */
export const itemWidth = (item: ComposeItem): Width => capped(item, item.priority ?? 1);

/** A width for an item, at most two columns when it is portrait. */
const capped = (item: ComposeItem, width: Width): Width =>
  item.portrait ? (Math.min(width, 2) as Width) : width;

/** An item's width in a section: the full row in a wide section, else its own. */
const widthIn = (item: ComposeItem, section: Section | undefined): Width =>
  section?.look === "wide" ? capped(item, 3) : itemWidth(item);

/**
 * The map a section with the `map` look shows first: a route map of its pictures' places. Its id
 * is the section's with `-map` after it.
 */
export const mapBlockOf = (section: Section): Block => ({
  id: `${section.id}-map`,
  type: "place",
  places: { section: section.id },
  look: "route-map",
  at: { start: section.id },
});

/** A block's width: its own, else the whole row. */
export const blockWidth = (block: Block): Width => block.width ?? 3;

/** Orders items oldest first: by time taken, those with none last, then by number. */
const byTime = (a: ComposeItem, b: ComposeItem): number => {
  if (Boolean(a.taken) !== Boolean(b.taken)) return a.taken ? -1 : 1;
  const ta = a.taken ? wallTime(a.taken) : "";
  const tb = b.taken ? wallTime(b.taken) : "";
  return ta < tb
    ? -1
    : ta > tb
      ? 1
      : String(a.id).localeCompare(String(b.id), "en", { numeric: true });
};

/** Orders items A to Z by name, then by number. */
const byName = (a: ComposeItem, b: ComposeItem): number =>
  (a.name ?? "").localeCompare(b.name ?? "", "en", { numeric: true, sensitivity: "base" }) ||
  String(a.id).localeCompare(String(b.id), "en", { numeric: true });

/** A row while it is built. */
interface Draft {
  readonly id: string;
  readonly section?: Section;
  readonly group: Group;
  /** Its items in time order, oldest first. */
  readonly items: ComposeItem[];
}

/**
 * Lays a page out for one view.
 *
 * @param layout The page document's layout: its sections, blocks and flow.
 * @param items Every picture and film of the page, drafts left out.
 * @param view The tab, sort, filters and search.
 */
export const compose = (
  layout: PageLayout,
  items: readonly ComposeItem[],
  view: View = {},
): Composed => {
  const sort = view.sort ?? "oldest";
  const kept = items.filter(
    (i) => passes(i, view.filters, view.words) && (view.only?.has(i.id) ?? true),
  );
  const ordered =
    sort === "az"
      ? kept.toSorted(byName)
      : sort === "newest"
        ? kept.toSorted(byTime).toReversed()
        : kept.toSorted(byTime);
  const base = { items: ordered, shown: ordered.length, total: items.length };
  if (view.tab === "map") return { ...base, rows: [], flat: false };
  if (sort === "az")
    return {
      ...base,
      flat: true,
      rows: ordered.length
        ? [
            {
              kind: "group",
              id: "rest",
              group: null,
              cells: ordered.map((item) => ({ kind: "item", item, width: itemWidth(item) })),
            },
          ]
        : [],
    };
  const rows =
    layout.flow === "written"
      ? written(layout, items, new Set(kept), sort)
      : items.length === 0
        ? blocksAlone(layout, view, sort)
        : byTimeRows(layout, items, new Set(kept), sort, view.rail ?? "day");
  return { ...base, flat: false, rows };
};

/** The group an item sits in on the rail. */
const groupOf = (
  item: ComposeItem,
  rail: View["rail"],
  firstDayNumber: number,
): { id: string; group: Group } => {
  if (rail !== "day" && rail !== undefined)
    return item.part !== undefined
      ? { id: `part-${item.part}`, group: { part: item.part } }
      : { id: "rest", group: null };
  if (!item.taken) return { id: "rest", group: null };
  const day = dayNumber(wallTime(item.taken).slice(0, 10)) - firstDayNumber + 1;
  return { id: `day-${day}`, group: { day } };
};

/**
 * The rows of a page laid out by time that has no picture or film yet: its blocks at a time, by
 * day, while no filter or search is on. Blocks tied to a picture or a section have nothing to sit
 * by, which the checks refuse.
 */
const blocksAlone = (layout: PageLayout, view: View, sort: Sort): Row[] => {
  const on =
    (view.words ?? "").trim() !== "" ||
    FACETS.some((f) => (view.filters?.[f] ?? []).length > 0) ||
    view.only !== undefined;
  if (on || layout.rest === "hidden") return [];
  const timed = layout.blocks
    .flatMap((block) =>
      block.at && "time" in block.at ? [{ block, at: wallTime(block.at.time) }] : [],
    )
    .toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const first = timed[0] ? dayNumber(timed[0].at.slice(0, 10)) : 0;
  const days = new Map<number, Cell[]>();
  for (const { block, at } of timed) {
    const day = dayNumber(at.slice(0, 10)) - first + 1;
    days.set(day, [...(days.get(day) ?? []), { kind: "block", block, width: blockWidth(block) }]);
  }
  const rows: Row[] = [...days].map(([day, cells]) => ({
    kind: "group",
    id: `day-${day}`,
    group: { day },
    cells: sort === "newest" ? cells.toReversed() : cells,
  }));
  return sort === "newest" ? rows.toReversed() : rows;
};

/** The rows of a page laid out by time. */
const byTimeRows = (
  layout: PageLayout,
  all: readonly ComposeItem[],
  kept: ReadonlySet<ComposeItem>,
  sort: Sort,
  rail: NonNullable<View["rail"]>,
): Row[] => {
  const timeline = all.toSorted(byTime);
  const days = timeline.flatMap((i) => (i.taken ? [wallTime(i.taken).slice(0, 10)] : []));
  const first = days.length ? dayNumber(days[0] as string) : 0;
  const owner = sectionOf(layout.sections, timeline);
  // Every row the page has, filters aside, so a block keeps its place when its row narrows.
  const drafts = new Map<string, Draft>();
  for (const item of timeline) {
    const sectionId = owner.get(item.id);
    const section = layout.sections.find((s) => s.id === sectionId);
    const { id, group } = section ? { id: section.id, group: null } : groupOf(item, rail, first);
    const row = drafts.get(id) ?? { id, group, items: [], ...(section && { section }) };
    row.items.push(item);
    drafts.set(id, row);
  }
  const rowOfItem = new Map<ItemRef, Draft>();
  for (const row of drafts.values()) for (const item of row.items) rowOfItem.set(item.id, row);

  // Where each block goes: beside an item, at a section's edge, or by time among a row's items.
  const beside = new Map<ItemRef, { before: Block[]; after: Block[] }>();
  const edges = new Map<string, { start: Block[]; end: Block[] }>();
  const timed = new Map<Draft, { block: Block; at: string }[]>();
  const maps = layout.sections.filter((sec) => sec.look === "map").map(mapBlockOf);
  for (const block of [...maps, ...layout.blocks]) {
    const at = block.at as At;
    if ("before" in at || "after" in at) {
      const ref = "before" in at ? at.before : at.after;
      const side = beside.get(ref) ?? { before: [], after: [] };
      side["before" in at ? "before" : "after"].push(block);
      beside.set(ref, side);
    } else if ("start" in at || "end" in at) {
      const id = "start" in at ? at.start : at.end;
      const edge = edges.get(id) ?? { start: [], end: [] };
      edge["start" in at ? "start" : "end"].push(block);
      edges.set(id, edge);
    } else {
      const time = wallTime(at.time);
      // The row of its own day's picture taken last by then, else of that day's first; on a day
      // with no picture, the row of the last picture taken by then, else of the first one.
      const sameDay = timeline.filter(
        (i) => i.taken !== undefined && wallTime(i.taken).slice(0, 10) === time.slice(0, 10),
      );
      const before = (i: ComposeItem): boolean =>
        i.taken !== undefined && wallTime(i.taken) <= time;
      const anchor =
        sameDay.findLast(before) ?? sameDay[0] ?? timeline.findLast(before) ?? timeline[0];
      const row = anchor && rowOfItem.get(anchor.id);
      if (row) timed.set(row, [...(timed.get(row) ?? []), { block, at: time }]);
    }
  }

  const newest = sort === "newest";
  const rows: { row: Row; key: string }[] = [];
  for (const draft of drafts.values()) {
    // Everything else hidden: only the sections' rows show.
    if (layout.rest === "hidden" && !draft.section) continue;
    const shown = draft.items.filter((i) => kept.has(i));
    if (shown.length === 0) continue;
    // Items and timed blocks in time order, then each item with its blocks beside it.
    const entries: ({ item: ComposeItem } | { block: Block; at: string })[] = [
      ...shown.map((item) => ({ item })),
      ...(timed.get(draft) ?? []),
    ].toSorted((a, b) => {
      const ta = "item" in a ? (a.item.taken ? wallTime(a.item.taken) : "\uffff") : a.at;
      const tb = "item" in b ? (b.item.taken ? wallTime(b.item.taken) : "\uffff") : b.at;
      // A block at the same time as a picture follows it.
      return ta < tb ? -1 : ta > tb ? 1 : Number("block" in a) - Number("block" in b);
    });
    const cells: Cell[] = [];
    for (const entry of newest ? entries.toReversed() : entries) {
      if ("block" in entry) {
        cells.push({ kind: "block", block: entry.block, width: blockWidth(entry.block) });
        continue;
      }
      const side = beside.get(entry.item.id);
      const lead = newest ? side?.after : side?.before;
      const then = newest ? side?.before : side?.after;
      for (const b of lead ?? []) cells.push({ kind: "block", block: b, width: blockWidth(b) });
      cells.push({ kind: "item", item: entry.item, width: widthIn(entry.item, draft.section) });
      for (const b of then ?? []) cells.push({ kind: "block", block: b, width: blockWidth(b) });
    }
    const edge = draft.section && edges.get(draft.section.id);
    const withEdges = edge
      ? [
          ...edge.start.map((b): Cell => ({ kind: "block", block: b, width: blockWidth(b) })),
          ...cells,
          ...edge.end.map((b): Cell => ({ kind: "block", block: b, width: blockWidth(b) })),
        ]
      : cells;
    // A section sits by its earliest picture oldest first, by its latest newest first; a day by
    // its own first or last. Rows of no time go last.
    const times = shown.flatMap((i) => (i.taken ? [wallTime(i.taken)] : []));
    const key = times.length ? (newest ? (times.at(-1) as string) : (times[0] as string)) : "";
    const row: Row = draft.section
      ? {
          kind: "section",
          id: draft.id,
          section: draft.section,
          span: spanOf(draft.items, rail, first),
          cells: withEdges,
        }
      : { kind: "group", id: draft.id, group: draft.group, cells: withEdges };
    rows.push({ row, key });
  }
  if (rail !== "day") {
    // Parts keep the gallery's order, sections fall between them by time, and a row of
    // pictures with no part comes last.
    const rank = new Map(rail.parts.map((p, i) => [`part-${p}`, i]));
    const byPart = rows
      .filter((r) => r.row.kind === "group" && rank.has(r.row.id))
      .toSorted((a, b) => (rank.get(a.row.id) as number) - (rank.get(b.row.id) as number));
    const byKey = rows.filter((r) => r.row.kind === "section").toSorted(byRowTime);
    const groups = newest ? byPart.toReversed() : byPart;
    // Newest first turns the timed sections around; a section of no time still comes last.
    const sections = newest
      ? [...byKey.filter((r) => r.key !== "").toReversed(), ...byKey.filter((r) => r.key === "")]
      : byKey;
    const before = (s: { key: string }, g: { key: string }): boolean =>
      s.key !== "" && g.key !== "" && (newest ? s.key > g.key : s.key < g.key);
    const out: { row: Row; key: string }[] = [];
    for (const g of groups) {
      while (sections[0] && before(sections[0], g)) out.push(sections.shift() as (typeof out)[0]);
      out.push(g);
    }
    const loose = rows.filter((r) => r.row.kind === "group" && !rank.has(r.row.id));
    return [...out, ...sections, ...loose].map((r) => r.row);
  }
  const sorted = rows.toSorted(byRowTime);
  if (newest) {
    const timedRows = sorted.filter((r) => r.key !== "").toReversed();
    return [...timedRows, ...sorted.filter((r) => r.key === "")].map((r) => r.row);
  }
  return sorted.map((r) => r.row);
};

/** Orders rows by their time, rows of no time last. */
const byRowTime = (a: { key: string }, b: { key: string }): number =>
  a.key === b.key ? 0 : a.key === "" ? 1 : b.key === "" ? -1 : a.key < b.key ? -1 : 1;

/** The first and last group a section's pictures come from. */
const spanOf = (
  items: readonly ComposeItem[],
  rail: NonNullable<View["rail"]>,
  first: number,
): { first: Group; last: Group } => {
  const groups = items.map((i) => groupOf(i, rail, first).group);
  return { first: groups[0] ?? null, last: groups.at(-1) ?? null };
};

/**
 * The rows of a page laid out as written: the blocks before the first section, then each section
 * with its own and the pictures it picks by hand, in the order written. A run of media shows the
 * pictures the filters leave; any picture no run or section names follows at the end, unless the
 * page hides it (`rest: hidden`).
 */
const written = (
  layout: PageLayout,
  all: readonly ComposeItem[],
  kept: ReadonlySet<ComposeItem>,
  sort: Sort,
): Row[] => {
  const byId = new Map(all.map((i) => [i.id, i]));
  const named = new Set<ItemRef>();
  const sectionOfBlock = (block: Block): Section | undefined => {
    const at = block.at;
    const id = at && ("start" in at ? at.start : "end" in at ? at.end : undefined);
    return layout.sections.find((sec) => sec.id === id);
  };
  /** The items of some refs that show, each named. */
  const shownOf = (refs: readonly ItemRef[]): ComposeItem[] =>
    refs.flatMap((ref) => {
      named.add(ref);
      const item = byId.get(ref);
      return item && kept.has(item) ? [item] : [];
    });
  const cellsOf = (block: Block): Cell[] => {
    if (block.type !== "media") return [{ kind: "block", block, width: blockWidth(block) }];
    const section = sectionOfBlock(block);
    return shownOf(block.items).map((item) => ({
      kind: "item",
      item,
      width:
        block.width !== undefined && section?.look !== "wide"
          ? capped(item, block.width)
          : widthIn(item, section),
    }));
  };
  const lead: Cell[] = [];
  // Each section's start blocks, then its end blocks, each in the order written.
  const starts = new Map<string, Cell[]>();
  const ends = new Map<string, Cell[]>();
  const add = (to: Map<string, Cell[]>, id: string, cells: Cell[]): void => {
    to.set(id, [...(to.get(id) ?? []), ...cells]);
  };
  const maps = layout.sections.filter((sec) => sec.look === "map").map(mapBlockOf);
  for (const block of [...maps, ...layout.blocks]) {
    const at = block.at;
    const cells = cellsOf(block);
    if (at && "start" in at) add(starts, at.start, cells);
    else if (at && "end" in at) add(ends, at.end, cells);
    else lead.push(...cells);
  }
  const rows: Row[] = [];
  if (lead.length) rows.push({ kind: "group", id: "lead", group: null, cells: lead });
  for (const section of layout.sections) {
    // Its hand picks follow what is written in it, in time order; one a run names already stays there.
    const picks = shownOf((section.rule?.items ?? []).filter((ref) => !named.has(ref))).toSorted(
      byTime,
    );
    const cells = [
      ...(starts.get(section.id) ?? []),
      ...(ends.get(section.id) ?? []),
      ...(sort === "newest" ? picks.toReversed() : picks).map((item): Cell => ({
        kind: "item",
        item,
        width: widthIn(item, section),
      })),
    ];
    // A section keeps its heading and words when nothing shows inside it, but not when it has none.
    if (cells.length || section.title || section.text)
      rows.push({ kind: "section", id: section.id, section, span: null, cells });
  }
  const rest =
    layout.rest === "hidden"
      ? []
      : all.filter((i) => !named.has(i.id) && kept.has(i)).toSorted(byTime);
  if (rest.length)
    rows.push({
      kind: "group",
      id: "rest",
      group: null,
      cells: (sort === "newest" ? rest.toReversed() : rest).map((item) => ({
        kind: "item",
        item,
        width: itemWidth(item),
      })),
    });
  return rows;
};
