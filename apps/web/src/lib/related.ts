// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a detail page shows under "More from …": the items closest to the one on the page, in
 * place of the same first three on every page.
 *
 * @module
 */

/** What an item is compared by. */
interface Comparable {
  readonly slug: string;
  readonly year: number;
}

/**
 * The items that go with one: those that share a tag first, then those alike in each further way
 * given (a recipe's course, a project's type), then the rest; newest first within each, and equal
 * ones in the list's own order.
 *
 * @param of The item on the page, which is left out.
 * @param all Every item of its kind.
 * @param ways What two items can share, closest first: each gives an item's marks of that kind.
 * @param n How many to show.
 */
export const relatedTo = <T extends Comparable>(
  of: T,
  all: readonly T[],
  ways: readonly ((item: T) => readonly string[])[],
  n = 3,
): T[] => {
  const mine = ways.map((marks) => new Set(marks(of)));
  /** The first way an item is like the page's, or the count of ways when it is like it in none. */
  const rank = (item: T): number => {
    const at = ways.findIndex((marks, i) => marks(item).some((mark) => mine[i]?.has(mark)));
    return at < 0 ? ways.length : at;
  };
  return all
    .filter((item) => item.slug !== of.slug)
    .map((item) => ({ item, rank: rank(item) }))
    .toSorted((a, b) => a.rank - b.rank || b.item.year - a.item.year)
    .slice(0, n)
    .map(({ item }) => item);
};
