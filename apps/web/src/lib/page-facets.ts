// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Filter menu of a page's toolbar: for each facet (Who, What, Scene, place, photo or film) its
 * tags in the order the photos first carry them, each with how many photos have it. A facet whose
 * tags would pick out every photo (none, or one tag that every photo has) has nothing to choose and
 * shows none. A tag's every level is a tag of its own,
 * named by its last level; a place is its town, else its state or country.
 *
 * @module
 */

import { FACETS, valuesOf, type ComposeItem, type Facet } from "@markurtz/page-format/compose";
import { tagLeaf } from "@markurtz/media-contract/tags";

/** One facet's tags, as the toolbar lists them. */
export interface FacetValues {
  readonly id: Facet;
  readonly values: readonly {
    readonly value: string;
    readonly label: string;
    readonly n: number;
  }[];
}

/**
 * Each facet's tags and counts.
 *
 * @param items The page's photos and films.
 * @param kinds The words for a photo and a film.
 */
export const facetsOf = (
  items: readonly ComposeItem[],
  kinds: { readonly photo: string; readonly film: string },
): FacetValues[] =>
  FACETS.map((id) => {
    const counts = new Map<string, number>();
    for (const item of items) {
      // A place's chip is its town, or the widest it has when it has none.
      const values = id === "place" ? valuesOf(item, "place").slice(0, 1) : valuesOf(item, id);
      for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const values = [...counts].map(([value, n]) => ({
      value,
      label:
        id === "kind" ? kinds[value as "photo" | "film"] : id === "place" ? value : tagLeaf(value),
      n,
    }));
    const picks = values.length > 1 || (values.length === 1 && values[0]!.n < items.length);
    return { id, values: picks ? values : [] };
  });
