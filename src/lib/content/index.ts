// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one way pages read content (N-125). The YAML files are bundled as text and checked once, when
 * this module loads, so a bad record fails the build with its file and record named.
 *
 * @module
 */

import accessibility from "../../../content/accessibility.yaml?raw";
import education from "../../../content/education.yaml?raw";
import labels from "../../../content/labels.yaml?raw";
import media from "../../../content/media.yaml?raw";
import posts from "../../../content/posts.yaml?raw";
import research from "../../../content/research.yaml?raw";
import roles from "../../../content/roles.yaml?raw";
import site from "../../../content/site.yaml?raw";
import software from "../../../content/software.yaml?raw";
import studio from "../../../content/studio.yaml?raw";
import talks from "../../../content/talks.yaml?raw";
import uses from "../../../content/uses.yaml?raw";
import workshop from "../../../content/workshop.yaml?raw";
import { loadContent, type ContentFile } from "./load";
import type { Image, Paper, Post, Project, Repo, Talk, Work } from "./schema";

export type * from "./schema";
export { ContentError, loadContent } from "./load";

const SOURCES: Record<ContentFile, string> = {
  site,
  labels,
  roles,
  education,
  software,
  research,
  talks,
  workshop,
  studio,
  posts,
  uses,
  accessibility,
  media,
};

/** Every content file, checked. */
export const content = loadContent((name) => SOURCES[name]);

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
/** An image's size and credit by key. */
export const imageByKey: (key: string) => Image = index(
  content.media.images,
  (m) => m.key,
  "image",
);

/** Posts newest first. */
export const postsByDate: readonly Post[] = [...content.posts].toSorted((a, b) =>
  b.date.localeCompare(a.date),
);
