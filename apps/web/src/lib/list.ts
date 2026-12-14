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

/** One item in a list, as the page normalizes it from content. */
export interface ListItem {
  /** The full card. */
  readonly card: Card;
  /** The highlight card for the pinned band. */
  readonly compact?: Card;
  /** The year the item sits under; 0 for items outside the timeline. */
  readonly year: number;
  /** The words search matches. */
  readonly text: string;
  /** Filter values by query parameter, such as `{ kind: ["library"] }`. */
  readonly facets: Readonly<Record<string, readonly string[]>>;
  /** Shown in the pinned band too. */
  readonly pinned?: boolean | undefined;
  /** The pinned band uses small cards. */
  readonly small?: boolean;
  /** An item outside the year groups (Software that isn't open source). */
  readonly closed?: boolean | undefined;
  /** Its priority in a priority timeline; 1 when left out. */
  readonly priority?: Priority | undefined;
  /**
   * Its sub-group within its group in a priority timeline, such as a recipe's main ingredient: a
   * smaller heading on the rail over its own rows. `rank` orders the sub-groups; items without one
   * come first, under the group's heading alone.
   */
  readonly sub?: { readonly label: string; readonly rank: number } | undefined;
}

/** One filter switch option: query parameter, value, label, and the parent section for sub-labels. */
export type Filter = readonly [param: string, value: string, label: string, parent?: string];

/** A group of items: label, the test for membership, its view, and whether it shows as a year rail. */
export type Group = readonly [
  label: string,
  test: (item: ListItem) => boolean,
  view?: string | undefined,
  asRail?: boolean,
];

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

/** The data attributes the filters and search read from one item. */
export const itemAttrs = (i: ListItem): Record<string, string> => ({
  "data-item": "",
  "data-year": String(i.year),
  "data-text": unmark(i.text.toLowerCase()),
  ...(i.priority ? { "data-p": String(i.priority) } : {}),
  ...(i.sub ? { "data-sub": i.sub.label, "data-sr": String(i.sub.rank) } : {}),
  ...Object.fromEntries(
    Object.entries(i.facets).map(([k, v]) => [`data-f-${k}`, v.map(slug).join(" ")]),
  ),
});

/** The years items fall in, newest first. */
export const yearsOf = (items: readonly ListItem[]): number[] =>
  [...new Set(items.map((i) => i.year).filter(Boolean))].toSorted((a, b) => b - a);

/** One group per year, newest first. */
export const yearGroups = (items: readonly ListItem[]): Group[] =>
  yearsOf(items).map((y): Group => [String(y), (i) => i.year === y]);

/** The filter options that match at least one item, with their counts. */
export const filterCounts = (items: readonly ListItem[], filters: readonly Filter[]) =>
  filters
    .map(([param, value, label, parent]) => {
      const token = slug(value);
      const n = items.filter((i) => (i.facets[param] ?? []).map(slug).includes(token)).length;
      return { param, value: token, label, n, parent };
    })
    .filter(({ n }) => n > 0);

/** The jump marks for a list's year groups. */
export const groupMarks = (items: readonly ListItem[], groups: readonly Group[]): JumpMark[] =>
  yearMarks(
    groups
      .filter(([label, test]) => isYear(label) && items.some(test))
      .map(([label, test]) => ({
        id: `y-${label}`,
        year: Number(label),
        n: items.filter(test).length,
      })),
  );

/** One item placed in a priority timeline: its width, and its place by date within its group. */
export interface PlacedItem {
  readonly item: ListItem;
  readonly width: Width;
  /** Its place in date order, newest first, for the one-column layout on a phone. */
  readonly order: number;
}

/** A sub-group in a priority timeline: its heading, if it has one, and its items in row order. */
export interface TimelinePart {
  readonly label?: string | undefined;
  readonly items: readonly PlacedItem[];
}

/** A group of years in a priority timeline, with its items in row order. */
export interface TimelineGroup {
  /** "2024", or "2017 to 2022" for joined years. */
  readonly label: string;
  /** The newest year, for its jump mark and link. */
  readonly year: number;
  readonly items: readonly PlacedItem[];
  /** Its sub-groups, in order, when its items have them; `items` holds theirs in turn. */
  readonly parts?: readonly TimelinePart[];
}

/** An item's sub-group rank for sorting: items without one come first. */
const rankOf = (i: ListItem): number => i.sub?.rank ?? -1;

/**
 * A list as a priority timeline: each year in rows its items' priorities fit, newest first.
 *
 * @param items The list's items in any order; they're sorted newest year first, then by sub-group, keeping their order otherwise.
 * @param joined The heading for joined years, with `{from}` and `{to}`.
 * @param names Names for the groups by their number, when they aren't years (Recipes' courses).
 */
export const timelineGroups = (
  items: readonly ListItem[],
  joined: string,
  names?: Readonly<Record<string, string>>,
): TimelineGroup[] => {
  const sorted = items
    .filter((i) => i.year)
    .toSorted((a, b) => b.year - a.year || rankOf(a) - rankOf(b));
  /** The rows' items, each with its place in date order among them, newest first. */
  const place = (rows: readonly Row[]): PlacedItem[] => {
    const byDate = rows.flatMap((r) => r.ids).toSorted((a, b) => a - b);
    return rows.flatMap((r) =>
      r.ids.map((id, k) => ({
        item: sorted[id] as ListItem,
        width: r.widths[k] as Width,
        order: byDate.indexOf(id),
      })),
    );
  };
  return fitTimeline(
    sorted.map((i) => ({ year: i.year, priority: i.priority, sub: i.sub?.rank })),
  ).map((g) => {
    const parts = g.parts?.map((p): TimelinePart => {
      const placed = place(p.rows);
      return { label: placed[0]?.item.sub?.label, items: placed };
    });
    const label = spanLabel(g.from, g.to, joined, names);
    return parts
      ? { label, year: g.to, items: parts.flatMap((p) => p.items), parts }
      : { label, year: g.to, items: place(g.rows) };
  });
};
