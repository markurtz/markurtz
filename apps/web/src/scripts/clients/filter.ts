// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Filtering a gallery: any number of tags can be on. Tags in the same facet widen the result, and
 * different facets narrow it; the search must match too. Who, What and Scene tags are Lightroom
 * keyword paths, and every level is a tag of its own: `Smith family` holds each Smith.
 *
 * @module
 */

import type { Gallery, Photo } from "@markurtz/media-contract/gallery";
import { $, $$ } from "../dom";
import { day, type Portal } from "./page";

/** The facets, in the Filter menu's order. */
export const FACETS = ["who", "what", "scene", "where", "delivery"] as const;
export type Facet = (typeof FACETS)[number];
/** What is switched on, per facet. */
export type Filters = Record<Facet, Set<string>>;

/** A keyword path's own name, its last level. (records' tagLeaf would bring zod into the portal.) */
const tagLeaf = (path: string): string => path.split("|").at(-1) as string;

/** Every level of keyword paths, each once: `A|B` is `A` and `A|B`. */
const levels = (paths: readonly string[] | undefined): string[] => [
  ...new Set(
    (paths ?? []).flatMap((path) =>
      path.split("|").map((_, i, all) => all.slice(0, i + 1).join("|")),
    ),
  ),
];

/** The value of a photo for a facet: always a list, empty when it has no tag. */
export const tagsOf = (p: Photo, facet: Facet): readonly string[] => {
  switch (facet) {
    case "delivery":
      return [p.delivery];
    case "where":
      return p.where ? [p.where] : [];
    default:
      return levels(p[facet]);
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
      ...[...levels(p.who), ...levels(p.what), ...levels(p.scene)].map(tagLeaf),
      p.where,
    ];
    searchTexts.set(p, words.filter(Boolean).join(" ").toLowerCase());
  }
};

/**
 * Each facet's values and how many photos have each, in the order they first appear (deliveries in
 * the gallery's order, a keyword's levels from the top). A facet with fewer than two values is left out: there is
 * nothing to choose.
 */
export const facetValues = (g: Gallery): Map<Facet, Map<string, number>> => {
  const out = new Map<Facet, Map<string, number>>();
  for (const facet of FACETS) {
    const counts = new Map<string, number>();
    if (facet === "delivery") for (const d of g.deliveries) counts.set(d.id, 0);
    for (const p of g.photos)
      for (const t of tagsOf(p, facet)) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [k, n] of counts) if (n === 0) counts.delete(k);
    if (counts.size >= 2) out.set(facet, counts);
  }
  return out;
};

/** The photos the filters and the search leave showing. */
export const shown = ({ state }: Portal): Photo[] =>
  (state.session?.gallery.photos ?? []).filter((p) => matches(p, state.filters, state.words));

/** Whether any filter or search is on. */
export const anyOn = ({ state }: Portal): boolean =>
  state.words !== "" || FACETS.some((f) => state.filters[f].size > 0);

/** A tag's name as the page shows it. */
const labelOf = (p: Portal, g: Gallery, facet: Facet, value: string): string => {
  if (facet === "delivery")
    return p.t("added", { date: day(g.deliveries.find((d) => d.id === value)?.date ?? "") });
  return tagLeaf(value);
};

/** A tag's button. */
const chip = (pressed: boolean, ...inside: (string | Node)[]): HTMLButtonElement => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip";
  b.setAttribute("aria-pressed", String(pressed));
  b.append(...inside);
  return b;
};

/** Lays out the Filter menu for a gallery: one row of tags per facet with something to choose. */
export const drawMenu = (p: Portal, g: Gallery): void => {
  labelPhotos(g, (date) => p.t("added", { date: day(date) }));
  const values = facetValues(g);
  for (const box of $$("[data-facet]", p.root)) {
    const facet = box.dataset["facet"] as Facet;
    const counts = values.get(facet);
    box.hidden = !counts;
    ($("[data-chips]", box) as HTMLElement).replaceChildren(
      ...[...(counts ?? [])].map(([value, n]) => {
        const count = document.createElement("i");
        count.textContent = String(n);
        const b = chip(false, labelOf(p, g, facet, value), " ", count);
        b.dataset["f"] = facet;
        b.dataset["v"] = value;
        return b;
      }),
    );
  }
  // A share page always offers Filter, even with nothing to choose; a client page leaves it out.
  p.el("[data-filter]").hidden = !p.isShare && values.size === 0;
  p.el("[data-tags]").replaceChildren(
    ...[...values].flatMap(([facet, counts]) =>
      [...counts.keys()].map((v) =>
        Object.assign(document.createElement("option"), { value: labelOf(p, g, facet, v) }),
      ),
    ),
  );
};

/** Brings the menu's tags, its badge and the row of active tags in step with the filters. */
export const drawActive = (p: Portal, g: Gallery): void => {
  const { filters } = p.state;
  for (const b of $$(".cg-pop .chip", p.root))
    b.setAttribute(
      "aria-pressed",
      String(filters[b.dataset["f"] as Facet].has(b.dataset["v"] as string)),
    );
  const active = FACETS.flatMap((f) => [...filters[f]].map((v): [Facet, string] => [f, v]));
  const badge = p.el("[data-badge]");
  badge.hidden = active.length === 0;
  badge.textContent = String(active.length);
  const row = p.el("[data-active]");
  row.hidden = active.length === 0;
  row.replaceChildren(
    ...active.map(([f, v]) => {
      const x = document.createElement("b");
      x.setAttribute("aria-hidden", "true");
      x.textContent = "×";
      const name = labelOf(p, g, f, v);
      const b = chip(true, name, x);
      b.dataset["off"] = "";
      b.dataset["f"] = f;
      b.dataset["v"] = v;
      b.setAttribute("aria-label", p.t("remove", { name }));
      return b;
    }),
  );
};

/** Turns one tag on, or off again. */
export const toggle = (p: Portal, facet: Facet, value: string): void => {
  const on = p.state.filters[facet];
  if (!on.delete(value)) on.add(value);
};

/** Turns every filter and the search off. */
export const clearAll = (p: Portal): void => {
  p.state.filters = noFilters();
  p.state.words = "";
  p.el<HTMLInputElement>("#cg-q").value = "";
};
