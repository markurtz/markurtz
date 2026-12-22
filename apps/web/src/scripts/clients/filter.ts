// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Filtering a gallery: any number of tags can be on. Tags in the same facet widen the result, and
 * different facets narrow it; the search must match too. Who, What and Scene tags are Lightroom
 * keyword paths, and every level is a tag of its own: `Smith family` holds each Smith. The
 * toolbar (scripts/toolbar.ts) keeps what is on; this fills its menu and matches photos to it.
 *
 * @module
 */

import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import { TAG_GROUPS, allLevels, tagLeaf } from "@markurtz/media-contract/tags";
import type { Toolbar } from "../toolbar";
import { shortDay } from "../../lib/dates";
import type { Portal } from "./page";

/** The facets, in the Filter menu's order. */
export const FACETS = [...TAG_GROUPS, "where", "delivery"] as const;
export type Facet = (typeof FACETS)[number];
/** What is switched on, per facet. */
export type Filters = Record<Facet, Set<string>>;

/** The value of a photo for a facet: always a list, empty when it has no tag. */
export const tagsOf = (p: Photo, facet: Facet): readonly string[] => {
  switch (facet) {
    case "delivery":
      return [p.delivery];
    case "where":
      return p.where ? [p.where] : [];
    default:
      return allLevels(p[facet]);
  }
};

/** An empty set of filters. */
export const noFilters = (): Filters => ({
  who: new Set(),
  what: new Set(),
  scene: new Set(),
  where: new Set(),
  delivery: new Set(),
});

/** The labels a photo can be found by, lowercase. Set once per gallery by `labelPhotos`. */
const searchTexts = new WeakMap<Photo, string>();
const searchText = (p: Photo): string => searchTexts.get(p) ?? "";

/** Whether a photo shows: every facet with tags on must have one of them, and the search must match. */
export const matches = (p: Photo, f: Filters, words: string): boolean =>
  FACETS.every((facet) => f[facet].size === 0 || tagsOf(p, facet).some((t) => f[facet].has(t))) &&
  (words === "" || words.split(/\s+/).every((w) => searchText(p).includes(w)));

/** Writes each photo's search text from its tags and the gallery's names for them. */
export const labelPhotos = (g: Gallery, deliveryLabel: (date: string) => string): void => {
  const parts = new Map(g.parts.map((p) => [p.id, p.title]));
  const deliveries = new Map(g.deliveries.map((d) => [d.id, deliveryLabel(d.date)]));
  for (const p of g.photos) {
    const words = [
      parts.get(p.part),
      deliveries.get(p.delivery),
      ...TAG_GROUPS.flatMap((group) => allLevels(p[group])).map(tagLeaf),
      p.where,
    ];
    searchTexts.set(p, words.filter(Boolean).join(" ").toLowerCase());
  }
};

/**
 * Each facet's values and how many photos have each, in the order they first appear (deliveries in
 * the gallery's order, a keyword's levels from the top). A facet with fewer than two values is left
 * out: there is nothing to choose. A gallery with a map keeps even one town, which its map can choose.
 */
export const facetValues = (g: Gallery): Map<Facet, Map<string, number>> => {
  const out = new Map<Facet, Map<string, number>>();
  for (const facet of FACETS) {
    const counts = new Map<string, number>();
    if (facet === "delivery") for (const d of g.deliveries) counts.set(d.id, 0);
    for (const p of g.photos)
      for (const t of tagsOf(p, facet)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [k, n] of counts) if (n === 0) counts.delete(k);
    // A town the map can choose is in the menu too, so its tag shows and can be taken off.
    if (counts.size >= (facet === "where" && g.places ? 1 : 2)) out.set(facet, counts);
  }
  return out;
};

/** The photos the filters and the search leave showing. */
export const shown = ({ state }: Portal): Photo[] =>
  (state.session?.gallery.photos ?? []).filter((p) =>
    matches(p, state.view.filters, state.view.words),
  );

/** Whether any filter or search is on. */
export const anyOn = ({ state }: Portal): boolean =>
  state.view.words !== "" || FACETS.some((f) => state.view.filters[f].size > 0);

/** A tag's name as the page shows it. */
const labelOf = (p: Portal, g: Gallery, facet: Facet, value: string): string => {
  if (facet === "delivery")
    return p.t("added", { date: shortDay(g.deliveries.find((d) => d.id === value)?.date ?? "") });
  return tagLeaf(value);
};

/**
 * Fills the toolbar's Filter menu for a gallery, one row of tags per facet with something to
 * choose, and the search box's suggestions.
 */
export const drawMenu = (p: Portal, g: Gallery, bar: Toolbar): void => {
  labelPhotos(g, (date) => p.t("added", { date: shortDay(date) }));
  const values = facetValues(g);
  bar.setFacets(
    Object.fromEntries(
      FACETS.map((facet) => [
        facet,
        [...(values.get(facet) ?? [])].map(([value, n]) => ({
          value,
          label: labelOf(p, g, facet, value),
          n,
        })),
      ]),
    ),
  );
  p.el("[data-tags]").replaceChildren(
    ...[...values].flatMap(([facet, counts]) =>
      [...counts.keys()].map((v) =>
        Object.assign(document.createElement("option"), { value: labelOf(p, g, facet, v) }),
      ),
    ),
  );
};
