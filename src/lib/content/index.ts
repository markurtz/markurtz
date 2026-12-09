// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one way pages read content. Astro loads and checks the collections (src/content.config.ts);
 * this module puts them together once, so a broken reference fails the build with its file named.
 *
 * @module
 */

import { getCollection } from "astro:content";
import { assemble, type Collections } from "./load";
import type {
  DocumentCollection,
  Image,
  Paper,
  Post,
  Project,
  RecordCollection,
  Repo,
  Talk,
  Work,
} from "./schema";

export type * from "./schema";
export type { Content, Site } from "./load";
export { ContentError } from "./load";

/** A record collection's entries. */
const entries = async (name: RecordCollection) =>
  (await getCollection(name)).map(({ id, data }) => ({ id, data }));

/** A single-document collection's document. */
const document = async (name: DocumentCollection) => (await getCollection(name))[0]?.data;

/** Every collection, put together and checked. */
export const content = assemble({
  roles: await entries("roles"),
  education: await entries("education"),
  software: await entries("software"),
  research: await entries("research"),
  talks: await entries("talks"),
  workshop: await entries("workshop"),
  studio: await entries("studio"),
  posts: await entries("posts"),
  labels: await document("labels"),
  uses: await document("uses"),
  accessibility: await document("accessibility"),
  media: await document("media"),
} as Collections);

/** Builds a lookup that fails loudly on a missing key, since content references are checked at load. */
const index = <T>(
  list: readonly T[],
  key: (item: T) => string,
  what: string,
): ((id: string) => T) => {
  const map = new Map(list.map((item) => [key(item), item]));
  return (id) => {
    const found = map.get(id);
    if (!found) throw new Error(`No ${what} "${id}" in content`);
    return found;
  };
};

/** A repository by id. */
export const repoById: (id: string) => Repo = index(content.software, (r) => r.id, "repository");
/** A paper or patent by id. */
export const paperById: (id: string) => Paper = index(content.research, (r) => r.id, "paper");
/** A talk by id. */
export const talkById: (id: string) => Talk = index(content.talks, (r) => r.id, "talk");
/** A workshop project by slug. */
export const projectBySlug: (slug: string) => Project = index(
  content.workshop,
  (r) => r.slug,
  "project",
);
/** A Studio work by slug. */
export const workBySlug: (slug: string) => Work = index(
  content.studio,
  (r) => r.slug,
  "Studio work",
);
/** A post by its slug, or its title when it is external. */
export const postByKey: (key: string) => Post = index(
  content.posts,
  (p) => p.slug ?? p.title,
  "post",
);
/** An image's size by key. */
export const imageByKey: (key: string) => Image = index(
  content.media.images,
  (m) => m.key,
  "image",
);

/** Posts newest first. */
export const postsByDate: readonly Post[] = [...content.posts].toSorted((a, b) =>
  b.date.localeCompare(a.date),
);
