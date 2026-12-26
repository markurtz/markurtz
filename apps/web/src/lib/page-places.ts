// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The places a place block shows, at town level: the whole page's, one section's, the photos'
 * around it, or places named by hand with their pins. Each place once, in the order the photos
 * first reach it, so two or more read as a route.
 *
 * @module
 */

import { sectionOf, wallTime } from "@markurtz/content/compose";
import type { Block, PageLayout } from "@markurtz/content/schema";
import type { PageItem } from "./page-items";

/** One place a block shows. */
export interface BlockPlace {
  readonly name: string;
  readonly country?: string | undefined;
  readonly pin?: readonly [number, number] | undefined;
}

/** An item's time by the clock where it was taken, as the page orders them; none sorts last. */
const at = (i: PageItem): string => (i.taken ? wallTime(i.taken) : "\uffff");

/** Each town the items were taken in, once, in time order. */
const townsOf = (items: readonly PageItem[]): BlockPlace[] => {
  const seen = new Map<string, BlockPlace>();
  const timed = items.toSorted((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
  for (const i of timed) {
    const name = i.place?.name ?? i.place?.town ?? i.place?.state ?? i.place?.country;
    if (!name) continue;
    const key = `${name}\u0000${i.place?.country ?? ""}`;
    if (!seen.has(key))
      seen.set(key, {
        name,
        ...(i.place?.country !== name && { country: i.place?.country }),
        ...(i.pin && { pin: i.pin }),
      });
  }
  return [...seen.values()];
};

/**
 * A place block's places.
 *
 * @param block The block.
 * @param layout Its page's layout, for a section's places.
 * @param items Every photo and film of the page.
 * @param near The photos and films in the block's row, for `nearby`.
 */
export const blockPlaces = (
  block: Extract<Block, { type: "place" }>,
  layout: PageLayout,
  items: readonly PageItem[],
  near: readonly PageItem[] = items,
): BlockPlace[] => {
  const { places } = block;
  if (Array.isArray(places))
    return places.map((p) => ({
      name: p.name,
      ...(p.country && { country: p.country }),
      ...(p.pin && { pin: p.pin }),
    }));
  if (places === "page") return townsOf(items);
  if (places === "nearby") return townsOf(near);
  const owner = sectionOf(layout.sections, items);
  return townsOf(items.filter((i) => owner.get(i.id) === places.section));
};
