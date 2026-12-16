// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The shared list every list page uses: what one item is, and the sums the list template
 * and the jump bar over each timeline make. `src/components/ListTemplate.astro` draws it.
 *
 * @module
 */

import type { CompactCard, SmallCard } from "./cards";
import type { Paper, Post, Project, Recipe, Repo, Talk, Work } from "./content";
import { slug, unmark } from "./html";
import { fitTimeline, spanLabel, type Priority, type Row, type Width } from "./timeline";

/** The card an item shows, by kind. */
export type Card =
  | { readonly kind: "repo"; readonly repo: Repo }
  | { readonly kind: "paper"; readonly paper: Paper }
  | { readonly kind: "talk"; readonly talk: Talk }
  | { readonly kind: "project"; readonly project: Project }
  | {
      readonly kind: "recipe";
      readonly recipe: Recipe;
      /** The animated drawing a recipe without a photo shows (a page-art subject). */
      readonly art?: string | undefined;
    }
  | { readonly kind: "studio"; readonly work: Work }
  | { readonly kind: "post"; readonly post: Post }
  | { readonly kind: "compact"; readonly card: CompactCard }
  | { readonly kind: "small"; readonly card: SmallCard };

/**
 * Where an item sits under one sort: its group, highest first (a year, a letter, a band), the
 * group's heading, and its place within the group, lowest first.
 */
export interface SortKey {
  readonly group: number;
  readonly label: string;
  readonly rank: number;
}

/** A list's own sort, beside time and name: Software's stars, Recipes' courses. */
export interface OwnSort {
  /** Its name in the address and the menu's value, such as `stars`. */
  readonly id: string;
  /** Its words in the Sort menu: "Most stars". */
  readonly label: string;
  /** Its words in the count line: "most stars first". */
  readonly phrase: string;
  /** Whether its groups keep their items' sub-groups (Recipes' courses, by what they're made of). */
  readonly subs?: boolean;
  /** Whether the list opens on it rather than on time. */
  readonly first?: boolean;
}

/** One way to sort a list, as the toolbar offers it. */
export interface ListSort extends OwnSort {
  /** A time sort's joined headings read "2017 to 2022"; the others "Breakfast · Desserts". */
  readonly time?: boolean;
}

/** One item in a list, as the page normalizes it from content. */
export interface ListItem {
  /** The full card. */
  readonly card: Card;
  /** The year the item sits under. */
  readonly year: number;
  /** Its name, for the A to Z sort. */
  readonly name: string;
  /** The words search matches. */
  readonly text: string;
  /** Filter values by query parameter, such as `{ kind: ["library"] }`. */
  readonly facets: Readonly<Record<string, readonly string[]>>;
  /** Its group under the time sort, when that isn't its year (In the works, Not public). */
  readonly time?: { readonly group: number; readonly label: string } | undefined;
  /** Its place under the list's own sort. */
  readonly own?: SortKey | undefined;
  /** Its priority in a priority timeline; 1 when left out. */
  readonly priority?: Priority | undefined;
  /**
   * Its sub-group within its group in a priority timeline, such as a recipe's main ingredient: a
   * smaller heading on the rail over its own rows. `rank` orders the sub-groups; items without one
   * come first, under the group's heading alone.
   */
  readonly sub?: { readonly label: string; readonly rank: number } | undefined;
}

/** One filter option: query parameter, value and label. */
export type Filter = readonly [param: string, value: string, label: string];

/** One group in the Filters panel: its options, each with how many items it matches. */
export interface FilterGroup {
  readonly param: string;
  /** Its heading in the panel: "Built at". */
  readonly label: string;
  /** How a chosen option reads as a chip, with `{value}`: "Built at {value}". */
  readonly chip: string;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly n: number;
  }[];
}

/** One stop on a jump bar. */
export interface JumpMark {
  readonly id: string;
  readonly label: string;
  readonly at: number;
  readonly n?: number;
}

/** The fewest stops a jump bar shows. */
export const MIN_JUMPS = 3;

/** Jump marks for groups labeled by year, newest first, placed on the span of years. */
export const yearMarks = (
  groups: readonly { id: string; year: number; n: number }[],
): JumpMark[] => {
  const ys = groups.map((g) => g.year);
  const hi = Math.max(...ys);
  const lo = Math.min(...ys);
  return groups.map((g) => ({
    id: g.id,
    label: String(g.year),
    n: g.n,
    at: hi === lo ? 0 : (hi - g.year) / (hi - lo),
  }));
};

/** Whether a group's label is a year. */
export const isYear = (label: string): boolean => /^\d{4}$/.test(label);

/** The class of a view's container. */
export const viewCls = (v: string): string => (v === "rc" ? "view rc-one" : `view view--${v}`);

/** The two sorts every list has, before its own. */
export const TIME = "new";
export const NAME = "az";
/** The key the list's own sort is stored under on each item. */
export const OWN = "own";

/** A name's letter for the A to Z rail: its first letter, without accents, or # for a digit. */
export const letterOf = (name: string): string => {
  const c = unmark(name)
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .charAt(0)
    .toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};

/**
 * Every item's place under each sort: time (its year, or its own time group, in the order given),
 * name (by letter, then A to Z) and the list's own sort when it has one.
 *
 * @param items The list's items, newest first.
 */
export const sortKeys = (items: readonly ListItem[]): Record<string, SortKey>[] => {
  const byName = items
    .map((i, k) => [unmark(i.name).toLowerCase(), k] as const)
    .toSorted(([a], [b]) => a.localeCompare(b, "en"));
  const nameRank = new Map(byName.map(([, k], r) => [k, r]));
  return items.map((i, k) => {
    const letter = letterOf(i.name);
    return {
      [TIME]: {
        group: i.time?.group ?? i.year,
        label: i.time?.label ?? String(i.year),
        rank: k,
      },
      [NAME]: {
        group: letter === "#" ? 0 : 100 - (letter.codePointAt(0) as number),
        label: letter,
        rank: nameRank.get(k) as number,
      },
      ...(i.own && { [OWN]: i.own }),
    };
  });
};

/** One group of a list under a sort: its heading, its anchor and its items in order. */
export interface SortGroup {
  readonly group: number;
  readonly label: string;
  readonly id: string;
  readonly items: readonly ListItem[];
}

/** A group's anchor: a year's is `y-2024`, any other's `g-` and its heading. */
export const groupId = (label: string): string =>
  isYear(label) ? `y-${label}` : `g-${slug(label)}`;

/**
 * A list's items in groups under one sort, highest group first, each in its order.
 *
 * @param sort The sort's key on each item: `new`, `az` or `own`.
 */
export const sortGroups = (
  items: readonly ListItem[],
  keys: readonly Record<string, SortKey>[],
  sort: string,
): SortGroup[] => {
  const placed = items
    .map((item, k) => ({ item, key: keys[k]?.[sort] as SortKey }))
    .toSorted((a, b) => b.key.group - a.key.group || a.key.rank - b.key.rank);
  const out: { group: number; label: string; id: string; items: ListItem[] }[] = [];
  for (const { item, key } of placed) {
    const last = out.at(-1);
    if (last?.group === key.group) last.items.push(item);
    else out.push({ group: key.group, label: key.label, id: groupId(key.label), items: [item] });
  }
  return out;
};

/** Each group's heading under one sort, by its number, for the browser to label what it regroups. */
export const sortNames = (
  keys: readonly Record<string, SortKey>[],
  sort: string,
): Record<string, string> =>
  Object.fromEntries(
    keys.flatMap((k) => (k[sort] ? [[String(k[sort].group), k[sort].label]] : [])),
  );

/** The data attributes the filters, search and sorts read from one item. */
export const itemAttrs = (i: ListItem, keys?: Record<string, SortKey>): Record<string, string> => ({
  "data-item": "",
  "data-year": String(i.year),
  "data-text": unmark(i.text.toLowerCase()),
  ...(i.priority ? { "data-p": String(i.priority) } : {}),
  ...(i.sub ? { "data-sub": i.sub.label, "data-sr": String(i.sub.rank) } : {}),
  ...Object.fromEntries(
    Object.entries(keys ?? {}).map(([id, k]) => [`data-k-${id}`, `${k.group} ${k.rank}`]),
  ),
  ...Object.fromEntries(
    Object.entries(i.facets).map(([k, v]) => [`data-f-${k}`, v.map(slug).join(" ")]),
  ),
});

/**
 * The Filters panel's groups, in the order their params first appear, each with the options that
 * match at least one item; a group left with none is dropped.
 *
 * @param labels Each group's heading by param; a group without one is headed by its param.
 * @param chips How each group's chosen options read as chips, with `{value}`; the option alone when
 *   left out.
 */
export const filterGroups = (
  items: readonly ListItem[],
  filters: readonly Filter[],
  labels: Readonly<Record<string, string>> = {},
  chips: Readonly<Record<string, string>> = {},
): FilterGroup[] => {
  const params = [...new Set(filters.map(([param]) => param))];
  return params
    .map((param) => ({
      param,
      label: labels[param] ?? param,
      chip: chips[param] ?? "{value}",
      options: filters
        .filter(([p]) => p === param)
        .map(([, value, label]) => {
          const token = slug(value);
          const n = items.filter((i) => (i.facets[param] ?? []).map(slug).includes(token)).length;
          return { value: token, label, n };
        })
        .filter(({ n }) => n > 0),
    }))
    .filter((g) => g.options.length > 0);
};

/** The jump marks for a list's groups under one sort. */
export const sortMarks = (groups: readonly SortGroup[]): JumpMark[] =>
  groups.map((g, k) => ({
    id: g.id,
    label: g.label,
    n: g.items.length,
    at: groups.length > 1 ? k / (groups.length - 1) : 0,
  }));

/** One item placed in a priority timeline: its width, and its place by date within its group. */
export interface PlacedItem {
  readonly item: ListItem;
  readonly width: Width;
  /** Its place in the sort's order, for the one-column layout on a phone. */
  readonly order: number;
}

/** A sub-group in a priority timeline: its heading, if it has one, and its items in row order. */
export interface TimelinePart {
  readonly label?: string | undefined;
  readonly items: readonly PlacedItem[];
}

/** A group (or joined groups) in a priority timeline, with its items in row order. */
export interface TimelineGroup {
  /** "2024", or "2017 to 2022" for joined years, "Breakfast · Desserts" for joined courses. */
  readonly label: string;
  /** Its anchor, from its first group: `y-2024`, `g-mains`. */
  readonly id: string;
  readonly items: readonly PlacedItem[];
  /** Its sub-groups, in order, when its items have them; `items` holds theirs in turn. */
  readonly parts?: readonly TimelinePart[];
}

/**
 * A list as a priority timeline under one sort: each group in rows its items' priorities fit, in
 * the sort's order. Under a sort with sub-groups, a group's items come by sub-group.
 *
 * @param joined The heading for joined groups, with `{from}` and `{to}`.
 * @param subs Whether the sort keeps sub-groups.
 */
export const timelineGroups = (
  items: readonly ListItem[],
  keys: readonly Record<string, SortKey>[],
  sort: string,
  joined: string,
  subs = false,
  even = false,
): TimelineGroup[] => {
  const rankOf = (i: ListItem): number => (subs ? (i.sub?.rank ?? -1) : -1);
  const sorted = sortGroups(items, keys, sort).flatMap((g) =>
    g.items.toSorted((a, b) => rankOf(a) - rankOf(b)).map((item) => ({ item, group: g.group })),
  );
  const names = sortNames(keys, sort);
  /** The rows' items, each with its place in the sort's order among them. */
  const place = (rows: readonly Row[]): PlacedItem[] => {
    const byOrder = rows.flatMap((r) => r.ids).toSorted((a, b) => a - b);
    return rows.flatMap((r) =>
      r.ids.map((id, k) => ({
        item: (sorted[id] as { item: ListItem }).item,
        width: r.widths[k] as Width,
        order: byOrder.indexOf(id),
      })),
    );
  };
  return fitTimeline(
    sorted.map(({ item, group }) => ({
      year: group,
      priority: item.priority,
      sub: subs ? item.sub?.rank : undefined,
    })),
    even,
  ).map((g) => {
    const parts = g.parts?.map((p): TimelinePart => {
      const placed = place(p.rows);
      return { label: placed[0]?.item.sub?.label, items: placed };
    });
    const label = spanLabel(g.from, g.to, joined, names);
    const id = groupId(names[String(g.to)] ?? String(g.to));
    return parts
      ? { label, id, items: parts.flatMap((p) => p.items), parts }
      : { label, id, items: place(g.rows) };
  });
};
