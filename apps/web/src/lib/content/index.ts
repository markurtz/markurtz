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
import { dirOf } from "@markurtz/content/kinds";
import type { PageLayout } from "@markurtz/content/schema";
import { CONTENT_DIR } from "./files";
import { DRAFTS_SHOWN, draftSlugs } from "./drafts";
import { assemble, collectionsOf, PLAIN, type Entry } from "./load";
import { heldRead, reportByPage } from "./dev-issues";
import { DOCUMENTS } from "./schema";
import { readGuides, type Guide } from "./guides";
import { readRecipes, readWeights, withPhotos } from "./recipes";
import { EXPERIMENTS_DIR, readExperiments, withPictures } from "./experiments";
import { DEV_SERVER } from "../env";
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
  Post,
  Project,
  RecordCollection,
  Repo,
  Talk,
  Work,
} from "./schema";

export type * from "./schema";
export type { Content, Site } from "./load";
export { COMING_SOON } from "./pictures";
export { ContentError } from "./problems";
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

/** Each plain record collection and each document, loaded before they are put together. */
const loaded = new Map(
  await Promise.all(PLAIN.map(async (name) => [name, await entries(name)] as const)),
);
const documents = new Map(
  await Promise.all(DOCUMENTS.map(async (name) => [name, await document(name)] as const)),
);

/** Every collection, put together and checked. */
export const content = assemble(
  collectionsOf({
    records: (name) => loaded.get(name) ?? [],
    document: (name) => documents.get(name),
    albums: albumDocs,
    projects: projectDocs,
    hosted: hostedDocs,
    media: await entries("media"),
    root: CONTENT_DIR,
  }),
  // The dev server keeps serving, each problem held for the page it costs; a build stops.
  DEV_SERVER ? reportByPage("assemble") : undefined,
);

/** Each page document's layout, by its page path (`studio/albums/antarctica`). */
const LAYOUTS = new Map<string, PageLayout>(
  (
    [
      [dirOf("album"), albumDocs],
      [dirOf("project"), projectDocs],
      [dirOf("post"), hostedDocs],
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
export const recipes = heldRead(
  "recipes",
  `/${dirOf("recipe")}`,
  CONTENT_DIR,
  () =>
    withPhotos(
      readRecipes(CONTENT_DIR, labels, gearIndex(content.toolkit)),
      content,
      DRAFTS_SHOWN,
      draftSlugs(CONTENT_DIR, "recipe"),
    ),
  [],
  DEV_SERVER,
);

/** Every experiment, newest first (src/content/lab/experiments/). */
export const experiments = heldRead(
  "experiments",
  `/${EXPERIMENTS_DIR}`,
  CONTENT_DIR,
  () => withPictures(readExperiments(CONTENT_DIR), content, draftSlugs(CONTENT_DIR, "experiment")),
  [],
  DEV_SERVER,
);

/** Each project's guide, by slug, for the projects that have one (`guide.cook` in its folder). */
const GUIDES = heldRead(
  "guides",
  `/${dirOf("project")}`,
  CONTENT_DIR,
  () =>
    readGuides(
      join(CONTENT_DIR, dirOf("project")),
      projectDocs.map(({ id, data }) => ({ slug: id, steps: data.steps })),
      gearIndex(content.toolkit),
      content.records,
      content.drafts,
    ),
  new Map<string, Guide>(),
  DEV_SERVER,
);

/**
 * A project's guide, if it has one.
 *
 * @param slug The project's slug.
 */
export const guideOf = (slug: string): Guide | undefined => GUIDES.get(slug);

/** Grams in a cup, by ingredient (site.yaml's weights). */
export const weights = heldRead(
  "weights",
  `/${dirOf("recipe")}`,
  CONTENT_DIR,
  () => readWeights(CONTENT_DIR),
  {},
  DEV_SERVER,
);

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
