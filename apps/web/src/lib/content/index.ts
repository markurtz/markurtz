// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one way pages read content. Astro loads and checks the collections (src/content.config.ts);
 * this module puts them together once, so a broken reference fails the build with its file named.
 *
 * @module
 */

import { getCollection } from "astro:content";
import { join } from "node:path";
import { pathOfFolder } from "@markurtz/media-contract/records";
import type { PageLayout } from "@markurtz/content/schema";
import { CONTENT_DIR } from "./files";
import { DRAFTS_SHOWN, draftPaths } from "./drafts";
import { assemble, mergePosts, type Collections, type Entry } from "./load";
import { reportByPage } from "./dev-issues";
import { albumRecords, hostedPost, PAGE_DIRS, pagesOf, projectRecords } from "./pages";
import { readGuides, type Guide } from "./guides";
import { draftRecipes, readRecipes, readWeights, withPhotos } from "./recipes";
import { draftExperiments, readExperiments, withPictures } from "./experiments";
import { gearIndex } from "../toolkit";
import { defaultLang, type Lang } from "../../i18n/ui";
import type {
  AlbumPage,
  HostedPage,
  ProjectPage,
  Labels,
  PageCopy,
  DocumentCollection,
  Image,
  Paper,
  ExternalPost,
  Post,
  Project,
  RecordCollection,
  Repo,
  Talk,
  Work,
} from "./schema";

export type * from "./schema";
export type { Content, Site } from "./load";
export { COMING_SOON, ContentError } from "./load";
export type { Recipe, RecipeIngredient, RecipeSection, RecipeStep, StepPart } from "./recipes";
export type { Experiment } from "./experiments";
export type { Guide } from "./guides";

/** A record collection's entries. */
const entries = async (name: RecordCollection | "media") =>
  (await getCollection(name)).map(({ id, data }) => ({ id, data }));

/** A single-document collection's document. */
const document = async (name: DocumentCollection) => (await getCollection(name))[0]?.data;

const albumDocs = (await entries("studio")) as Entry<AlbumPage>[];
const projectDocs = (await getCollection("projects")).map(({ id, data }) => ({
  id,
  data: data as ProjectPage,
}));
const hostedDocs = (await getCollection("hosted")).map(({ id, data }) => ({
  id,
  data: data as HostedPage,
}));

/** Every collection, put together and checked. */
export const content = assemble(
  {
    roles: await entries("roles"),
    education: await entries("education"),
    software: await entries("software"),
    research: await entries("research"),
    talks: await entries("talks"),
    // A project's slug is its folder's name, and its intro holds its words.
    projects: projectRecords(projectDocs),
    studio: albumRecords(albumDocs),
    posts: mergePosts(
      (await entries("posts")) as Entry<ExternalPost>[],
      hostedDocs.map(({ id, data }) => ({ id, data: hostedPost(data) })),
    ),
    labels: await document("labels"),
    toolkit: await document("toolkit"),
    accessibility: await document("accessibility"),
    media: await entries("media"),
    pages: [
      ...pagesOf(PAGE_DIRS.albums, albumDocs),
      ...pagesOf(PAGE_DIRS.projects, projectDocs),
      ...pagesOf(PAGE_DIRS.posts, hostedDocs),
    ],
    drafts: draftPaths(CONTENT_DIR),
  } as Collections,
  // The dev server keeps serving, each problem held for the page it costs; a build stops. (Read
  // through a cast: the repo's tools type-check this file without Vite's types.)
  (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV
    ? reportByPage("assemble")
    : undefined,
);

/** Each page document's layout, by its page path (`studio/albums/antarctica`). */
const LAYOUTS = new Map<string, PageLayout>(
  (
    [
      [PAGE_DIRS.albums, albumDocs],
      [PAGE_DIRS.projects, projectDocs],
      [PAGE_DIRS.posts, hostedDocs],
    ] as const
  ).flatMap(([dir, docs]) =>
    (docs as readonly Entry<PageLayout>[]).map(({ id, data }): [string, PageLayout] => [
      pathOfFolder(`${dir}/${id}`),
      {
        top: data.top,
        intro: data.intro,
        flow: data.flow,
        sections: data.sections,
        blocks: data.blocks,
      },
    ]),
  ),
);

/**
 * A page's layout from its page document: its top, intro, flow, sections and blocks. A page with
 * no document has an empty one.
 *
 * @param path Its page path, such as `studio/albums/antarctica`.
 */
export const pageLayout = (path: string): PageLayout =>
  LAYOUTS.get(path) ?? { flow: "time", sections: [], blocks: [] };

/** Every album's, project's and hosted post's layout, by page path. */
export const pageLayouts = (): ReadonlyMap<string, PageLayout> => LAYOUTS;

/** The labels filters narrow by (site.yaml's labels). */
export const labels = (await document("labels")) as Labels;

/** Every recipe, in course order, newest first in each (src/content/lab/recipes/). */
export const recipes = withPhotos(
  readRecipes(CONTENT_DIR, labels, gearIndex(content.toolkit)),
  content,
  DRAFTS_SHOWN,
  draftRecipes(CONTENT_DIR),
);

/** Every experiment, newest first (src/content/lab/experiments/). */
export const experiments = withPictures(
  readExperiments(CONTENT_DIR),
  content,
  draftExperiments(CONTENT_DIR),
);

/** Each project's guide, by slug, for the projects that have one (`guide.cook` in its folder). */
const GUIDES = readGuides(
  join(CONTENT_DIR, PAGE_DIRS.projects),
  projectDocs.map(({ id, data }) => ({ slug: id, steps: data.steps })),
  gearIndex(content.toolkit),
  content.records,
  content.drafts,
);

/**
 * A project's guide, if it has one.
 *
 * @param slug The project's slug.
 */
export const guideOf = (slug: string): Guide | undefined => GUIDES.get(slug);

/** Grams in a cup, by ingredient (site.yaml's weights). */
export const weights = readWeights(CONTENT_DIR);

/** The site's own pages' words, by language and page, such as `en/about`. */
const PAGES = new Map((await getCollection("pages")).map(({ id, data }) => [id, data]));

/**
 * One of the site's own pages' words.
 *
 * @param page The page's name, such as `about` (`OWN_PAGES` in static.ts).
 * @param lang The language.
 * @returns The page's front matter, checked.
 */
export const pageCopy = (page: string, lang: Lang = defaultLang): PageCopy => {
  const copy = PAGES.get(`${lang}/${page}`) ?? PAGES.get(`${defaultLang}/${page}`);
  if (!copy) throw new Error(`"${page}" is none of the site's own pages`);
  return copy;
};

/** Builds a lookup that fails loudly on a missing key, since content references are checked at load. */
const index = <T>(
  list: readonly T[],
  key: (item: T) => string,
  what: string,
): ((id: string) => T) => {
  const map = new Map(list.map((item) => [key(item), item]));
  return (id) => {
    // A list a test adds to after the build put it together is read again.
    const found = map.get(id) ?? list.find((item) => key(item) === id);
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
/** Lab's projects: one per project, its first part (build, then design, then code) standing for it. */
export const labProjects = (): Project[] => content.projects.filter((w) => w.sub === w.views[0]);
/** A Lab project by slug, as its first part shows it (its build, then its design, then its code). */
export const projectBySlug: (slug: string) => Project = index(
  labProjects(),
  (r) => r.slug,
  "project",
);
/** A Studio work by slug. */
export const workBySlug: (slug: string) => Work = index(
  content.studio,
  (r) => r.slug,
  "Studio work",
);
/** A Studio work's own page inside the site. */
export const workPath = (s: Pick<Work, "slug">): string => `studio/albums/${s.slug}/`;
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

/**
 * Home's portrait, which Home and About show: Home's first cover, a picture in its own media. None
 * until one is set; a cover that names no picture stops the build.
 */
export const portrait = (): string | undefined => {
  const key = pageCopy("home").cover;
  return key === undefined ? undefined : imageByKey(key).key;
};

/** Posts newest first. */
export const postsByDate: readonly Post[] = [...content.posts].toSorted((a, b) =>
  b.date.localeCompare(a.date),
);
