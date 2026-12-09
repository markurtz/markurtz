// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// astro:content for the unit tests, which run outside Astro: the same collections, read from
// content/ with the same parsers and schemas (src/lib/content/files.ts).
import { readCollections } from "../../src/lib/content/files";

const collections = readCollections();

/** A collection's entries; a single document is one entry named after its collection. */
export const getCollection = async (name: keyof typeof collections) => {
  const value = collections[name];
  return Array.isArray(value) ? value : [{ id: name, data: value }];
};
