// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The shared list every list page uses (N-055): what one item is, and the sums the list template
 * and the jump bar over each timeline make. `src/components/ListTemplate.astro` draws it.
 *
 * @module
 */

import type { CompactCard, SmallCard } from "./cards";
import type { Paper, Post, Project, Repo, Talk, Work } from "./content";
import { slug, unmark } from "./html";

/** The card an item shows, by kind. */
export type Card =
  | { readonly kind: "repo"; readonly repo: Repo }
  | { readonly kind: "closed" }
  | { readonly kind: "paper"; readonly paper: Paper }
  | { readonly kind: "talk"; readonly talk: Talk }
  | { readonly kind: "project"; readonly project: Project }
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
  /** An item outside the year groups (Software's closed-source stand-in). */
  readonly closed?: boolean;
}

/** One filter switch option: query parameter, value, label, and the parent section for sub-labels. */
export type Filter = readonly [param: string, value: string, label: string, parent?: string];

/** A group of items: label, the test for membership, its view, and whether it shows as a year rail. */
export type Group = readonly [
  label: string,
  test: (item: ListItem) => boolean,
  view?: string,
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

/** Jump marks for groups labelled by year, newest first, placed on the span of years. */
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
