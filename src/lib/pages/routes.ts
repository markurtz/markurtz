// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The route table (N-136, N-155): every public address and the page function that builds it.
 * The catch-all Astro page builds each one; the sitemap and llms.txt list the indexable ones.
 *
 * @module
 */

import { content } from "../content";
import type { PageContext } from "../html";
import { about, accessibility, colophon, linkExpired, privacy, uses } from "./about";
import { blogList } from "./blog";
import { home } from "./home";
import { professional, researchList, softwareList, speakingList } from "./professional";
import { studioEmbed, studioItem, studioList, studioWork, type Embed } from "./studio";
import { itemPath, studioItemsOf, type Page } from "./shared";
import { SUBS, workshopHub, workshopList, workshopProject } from "./workshop";

/** One route: its path inside the site (empty for home) and the function that builds its body. */
export interface Route {
  readonly path: string;
  readonly build: (ctx: PageContext) => Page;
}

/** One embed page: framable anywhere and never indexed (N-144). */
export interface EmbedRoute {
  readonly path: string;
  readonly build: (ctx: PageContext) => Embed;
}

/** Every page built with the site's layout, in site-map order. */
export const routes: readonly Route[] = [
  { path: "", build: home },
  { path: "professional/", build: professional },
  { path: "professional/software/", build: softwareList },
  { path: "professional/research/", build: researchList },
  { path: "professional/speaking/", build: speakingList },
  { path: "workshop/", build: workshopHub },
  ...Object.keys(SUBS).map((key) => ({ path: `workshop/${key}/`, build: workshopList(key) })),
  ...content.workshop.map((w) => ({
    path: `workshop/${w.sub}/${w.slug}/`,
    build: workshopProject(w),
  })),
  { path: "studio/", build: studioList },
  ...content.studio.map((s) => ({ path: `studio/${s.slug}/`, build: studioWork(s) })),
  ...content.studio.flatMap((s) =>
    studioItemsOf(s).map((which) => ({ path: itemPath(s, which), build: studioItem(s, which) })),
  ),
  { path: "blog/", build: blogList },
  { path: "about/", build: about },
  { path: "uses/", build: uses },
  { path: "colophon/", build: colophon },
  { path: "privacy/", build: privacy },
  { path: "accessibility/", build: accessibility },
  { path: "link-expired/", build: linkExpired },
];

/** Every embed page. */
export const embedRoutes: readonly EmbedRoute[] = content.studio.flatMap((s) =>
  studioItemsOf(s).map((which) => ({
    path: `embed/${itemPath(s, which)}`,
    build: studioEmbed(s, which),
  })),
);

/** Paths that are not for search engines or the site map. */
const PRIVATE = /^(embed\/|link-expired\/)/;

/** The indexable paths, for the sitemap and llms.txt. */
export const publicPaths = (): string[] =>
  routes.map((r) => r.path).filter((p) => !PRIVATE.test(p));
