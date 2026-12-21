// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a laid-out page's rail rows say: a day ("Day 4"), the days a section spans ("Day 4–5"), and
 * under it how many photos and films the row shows. The build and the browser (the toolbar, laying
 * the page out again) both label rows here.
 *
 * @module
 */

import type { Group, Row } from "@markurtz/page-format/compose";

/** The words rail rows are made of, each with `{n}` (or `{from}` and `{to}`) slots. */
export interface RailWords {
  readonly day: string;
  readonly days: string;
  readonly undated: string;
  readonly photo: string;
  readonly photos: string;
  readonly film: string;
  readonly films: string;
}

/** Fills a template's `{name}` slots. */
const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (m, name: string) => String(values[name] ?? m));

/**
 * A rail row's label: its day; for a section, the days it spans, else its title; "Undated" for
 * photos with no time.
 *
 * @param parts A gallery's parts' names, by id.
 */
export const railLabel = (
  row: Row,
  words: RailWords,
  parts: Readonly<Record<string, string>> = {},
): string => {
  const name = (g: Group): string | undefined =>
    g === null ? undefined : "day" in g ? fill(words.day, { n: g.day }) : (parts[g.part] ?? g.part);
  if (row.kind === "group") return name(row.group) ?? words.undated;
  const { first, last } = row.span ?? { first: null, last: null };
  const from = name(first);
  const to = name(last);
  if (first !== null && last !== null && "day" in first && "day" in last && first.day !== last.day)
    return fill(words.days, { from: first.day, to: last.day });
  if (from !== undefined && to !== undefined && from !== to) return `${from}–${to}`;
  return from ?? row.section.title ?? words.undated;
};

/** Under a rail row's label: how many photos and films it shows, "3 photos · 1 film". */
export const railSub = (row: Row, words: RailWords): string | undefined => {
  const kinds = row.cells.flatMap((c) => (c.kind === "item" ? [c.item.kind] : []));
  const photos = kinds.filter((k) => k === "photo").length;
  const films = kinds.length - photos;
  const parts = [
    photos ? fill(photos === 1 ? words.photo : words.photos, { n: photos }) : "",
    films ? fill(films === 1 ? words.film : words.films, { n: films }) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
};
