// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Site modules over content a test chose (test pass N-035): the collections given replace the
// repo's own, and the module is imported fresh so everything it builds from content sees them.
import { onTestFinished, vi } from "vitest";
import type { Entry } from "../../src/lib/content/load";
import { getCollection, overrides } from "./astro-content";

/** A record collection's entries, or a single document, keyed by collection name. */
export type CollectionOverrides = Readonly<Record<string, readonly Entry<unknown>[] | object>>;

/** Records as collection entries, each with its own id. */
export const entriesOf = <T extends object>(
  records: readonly T[],
  id: (r: T, i: number) => string = (_, i) => String(i),
): Entry<T>[] => records.map((data, i) => ({ id: id(data, i), data }));

/**
 * Imports a module fresh over the collections given, until the test finishes.
 *
 * @param collections The collections that replace the repo's own.
 * @param load Imports the module, such as `() => import("../../src/lib/cards")`.
 */
export const withCollections = async <T>(
  collections: CollectionOverrides,
  load: () => Promise<T>,
): Promise<T> => {
  Object.assign(overrides, collections);
  onTestFinished(() => {
    for (const k of Object.keys(collections)) delete (overrides as Record<string, unknown>)[k];
    vi.resetModules();
  });
  vi.resetModules();
  return load();
};

/**
 * Imports a module fresh with records added to the repo's own collections, until the test
 * finishes: the real records stay, so every reference between them still holds.
 *
 * @param more Records to add, by collection: each an entry (`{ id, data }`), or a record whose id is
 *   its `id` or `slug`. For a single
 *   document such as media, the lists to add to it, such as `{ media: { films: [...] } }`.
 * @param load Imports the module.
 */
export const withRecords = async <T>(
  more: Readonly<Record<string, readonly object[] | Readonly<Record<string, readonly unknown[]>>>>,
  load: () => Promise<T>,
): Promise<T> => {
  const collections: Record<string, Entry<unknown>[] | object> = {};
  const reals = await Promise.all(
    Object.keys(more).map(async (name) => (await getCollection(name as never)) as Entry<unknown>[]),
  );
  for (const [n, [name, records]] of Object.entries(more).entries()) {
    const real = reals[n] ?? [];
    if (!Array.isArray(records)) {
      const doc = { ...(real[0]?.data as Record<string, unknown[]>) };
      for (const [k, v] of Object.entries(records as Readonly<Record<string, readonly unknown[]>>))
        doc[k] = [...(doc[k] ?? []), ...v];
      collections[name] = doc;
      continue;
    }
    collections[name] = [
      ...real,
      ...records.map((r, i): Entry<unknown> => {
        // An entry as it is ({ id, data }), or a record named by its own id or slug.
        if ("data" in r && "id" in r) return r as Entry<unknown>;
        const named = r as { id?: string; slug?: string };
        return { id: named.id ?? named.slug ?? `extra-${i}`, data: r };
      }),
    ];
  }
  return withCollections(collections, load);
};
