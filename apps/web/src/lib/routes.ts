// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The route table: every public address and what its head says (title,
 * description, preview image). Each page's head reads its row, and the sitemap, llms.txt and the
 * preview images list from it, so they always agree.
 *
 * @module
 */

import { fill } from "./cards";
import { content, pageCopy, recipes, type PageCopy } from "./content";
import { labProjects } from "./items";
import { albumMapPath, countriesOf, placePath, placesOf } from "./places";
import { postsIn } from "./items";
import { useTranslations } from "../i18n/utils";
import {
  itemAlt,
  itemDescription,
  itemPath,
  workPath,
  itemTitle,
  studioItemsOf,
  workDescription,
} from "./studio";
import { siteConfig } from "../site.config";

/** What a page's head shows. */
export interface PageMeta {
  /** The page's path inside the site, such as `studio/` (empty for home). */
  readonly path: string;
  /** The page title; the home page uses the site name alone. */
  readonly title: string;
  /** The meta description; the site's when the page has none. */
  readonly description?: string | undefined;
  /** The menu entry to mark as current, such as `professional/`. */
  readonly current?: string | undefined;
  /** Keep the page out of search engines. */
  readonly noindex?: boolean | undefined;
  /** The home page: website type, site name title, Person data. */
  readonly home?: boolean | undefined;
  /** The photo the page is about, for its link preview. */
  readonly image?: string | undefined;
  /** The preview image's alternative text. */
  readonly imageAlt?: string | undefined;
  /** The film the page is about, for its link preview. */
  readonly film?: { readonly key: string } | null | undefined;
  /** Where search engines should look instead: the original of a post brought over. */
  readonly canonical?: string | undefined;
}

/** The menu entry a path sits under, if any. */
const currentOf = (path: string): string | undefined =>
  siteConfig.menu.find(
    (m) =>
      (m.path && path.startsWith(m.path)) || (m.pages ?? []).some((p) => path.startsWith(p.path)),
  )?.path;

/** A page's row from its words in src/content/pages. */
const fromCopy = (path: string, copy: PageCopy, extra: Partial<PageMeta> = {}): PageMeta => ({
  path,
  title: copy.title,
  description: copy.description ?? copy.lede,
  current: currentOf(path),
  ...extra,
});

/**
 * Studio's place pages and album maps, from the albums' places as they are now: the places come
 * from uploaded photos, so they're worked out each time rather than kept.
 */
const placeRoutes = (): PageMeta[] => [
  ...countriesOf().flatMap((c): PageMeta[] => {
    const country: PageMeta = {
      path: placePath(c),
      title: c.name,
      description: fill("map.description", { place: c.name }),
      current: "studio/",
    };
    return [country].concat(
      c.split
        ? c.places.map((p): PageMeta => ({
            path: placePath(c, p),
            title: p.name,
            description: fill("map.description", { place: `${p.name}, ${c.name}` }),
            current: "studio/",
          }))
        : [],
    );
  }),
  ...content.studio
    .filter((s) => placesOf(s).length > 0)
    .map((s): PageMeta => ({
      path: albumMapPath(s),
      title: `${s.title}: ${useTranslations()("map.map")}`,
      description: workDescription(s),
      current: "studio/",
      image: s.photos[0] ?? "",
    })),
];

/** Every page built with the site's layout, in site-map order. */
export const routes: readonly PageMeta[] = [
  fromCopy("", pageCopy("home"), { home: true, description: undefined }),
  fromCopy("professional/", pageCopy("professional")),
  ...["software", "research", "speaking"].map((p) => fromCopy(`professional/${p}/`, pageCopy(p))),
  fromCopy("lab/projects/", pageCopy("projects")),
  ...labProjects().map((w): PageMeta => ({
    path: `lab/projects/${w.slug}/`,
    title: w.title,
    description: w.desc,
    current: "lab/projects/",
    image: w.img ?? "",
  })),
  fromCopy("lab/recipes/", pageCopy("recipes")),
  ...recipes.map((r): PageMeta => ({
    path: `lab/recipes/${r.slug}/`,
    title: r.title,
    description: r.line,
    current: "lab/projects/",
    image: r.image ?? "",
  })),
  // Cooking several recipes at once: picked in this browser, so nothing there for search engines.
  {
    path: "lab/recipes/cook/",
    title: fill("recipe.cookTitle", {}),
    description: fill("recipe.cookLede", {}),
    current: "lab/projects/",
    noindex: true,
  },
  fromCopy("lab/experiments/", pageCopy("experiments"), { noindex: true }),
  fromCopy("studio/", pageCopy("studio")),
  fromCopy("studio/map/", pageCopy("studio")),
  ...placeRoutes(),
  ...content.studio.map((s): PageMeta => ({
    path: workPath(s),
    title: s.title,
    description: workDescription(s),
    current: "studio/",
    image: s.photos[0] ?? "",
  })),
  ...content.studio
    .filter((s) => placesOf(s).length > 0)
    .map((s): PageMeta => ({
      path: albumMapPath(s),
      title: `${s.title}: ${useTranslations()("map.map")}`,
      description: workDescription(s),
      current: "studio/",
      image: s.photos[0] ?? "",
    })),
  ...content.studio.flatMap((s) =>
    studioItemsOf(s).map((which): PageMeta => ({
      path: itemPath(s, which),
      title: itemTitle(s, which),
      description: itemDescription(s, which),
      current: "studio/",
      image: typeof which === "number" ? (s.photos[which - 1] as string) : "",
      imageAlt: itemAlt(s, which),
      film: which === "film" ? s.film : null,
    })),
  ),
  fromCopy("blog/", pageCopy("blog")),
  ...content.posts
    .filter((p) => p.hosted)
    .map((p): PageMeta => ({
      path: `blog/${p.slug}/`,
      title: p.title,
      description: p.excerpt,
      current: "blog/",
      image: p.img ?? "",
      canonical: p.firstRan?.url,
    })),
  // Explainers and Notes stay out of the sitemap and site search until each has its first entry.
  // An empty list stays out of the sitemap and search until it has a post.
  fromCopy("blog/explainers/", pageCopy("explainers"), {
    noindex: postsIn("explainers").length === 0,
  }),
  fromCopy("blog/notes/", pageCopy("notes"), { noindex: postsIn("notes").length === 0 }),
  fromCopy("about/", pageCopy("about")),
  fromCopy("toolkit/", pageCopy("toolkit")),
  fromCopy("colophon/", pageCopy("colophon")),
  fromCopy("privacy/", pageCopy("privacy")),
  fromCopy("accessibility/", pageCopy("accessibility"), {
    description: content.accessibility.lede,
  }),
  fromCopy("link-expired/", pageCopy("link-expired"), { noindex: true, description: undefined }),
  // The client portal: a client's own galleries, and the page every share link opens. Private.
  fromCopy("studio/clients/", pageCopy("clients"), { noindex: true }),
  fromCopy("s/", pageCopy("clients"), {
    noindex: true,
    title: pageCopy("clients").strings?.["upShare"] ?? "",
  }),
];

/** The page for a missing address: never indexed, never in the site map. */
export const notFoundMeta: PageMeta = {
  path: "",
  title: pageCopy("404").title,
  noindex: true,
};

const BY_PATH = new Map(routes.map((r) => [r.path, r]));

/**
 * A page's row.
 *
 * @param path The page's path inside the site.
 * @returns What its head shows.
 */
export const routeMeta = (path: string): PageMeta => {
  const meta = BY_PATH.get(path) ?? placeRoutes().find((r) => r.path === path);
  if (!meta) throw new Error(`No route for "${path}": add it to src/lib/routes.ts`);
  return meta;
};

/** Every embed page's path: framable anywhere and never indexed. */
export const embedPaths: readonly string[] = content.studio.flatMap((s) =>
  studioItemsOf(s).map((which) => `embed/${itemPath(s, which)}`),
);

/** Paths that are not for search engines or the site map. */
const PRIVATE = /^(embed\/|link-expired\/|studio\/clients\/|s\/|lab\/recipes\/cook\/)/;

/** The indexable paths, for the sitemap and llms.txt: no private page and none marked noindex. */
export const publicPaths = (): string[] =>
  routes.filter((r) => !r.noindex && !PRIVATE.test(r.path)).map((r) => r.path);
