// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The route table: every public address and what its head says (title,
 * description, preview image). Each page's head reads its row, and the sitemap, llms.txt and the
 * preview images list from it, so they always agree.
 *
 * @module
 */

import { pageIssues } from "@markurtz/content/checks";
import type { PageLayout } from "@markurtz/content/schema";
import { fill } from "./cards";
import { posterKey } from "./html";
import {
  content,
  ContentError,
  experiments,
  labProjects,
  pageCopy,
  pageLayouts,
  recipes,
  type PageCopy,
} from "./content";
import { reportByPage } from "./content/dev-issues";
import type { Report } from "./content/load";
import { countriesOf, placePath } from "./places";
import { postsIn } from "./items";
import {
  itemAlt,
  itemDescription,
  itemPath,
  workPath,
  itemTitle,
  studioItemsOf,
  workDescription,
} from "./studio";
import { DEV_SERVER } from "./env";
import { unlisted } from "./private-paths";
import { siteConfig } from "../site.config";
import { entryPath } from "./entries";
import { useTranslations } from "../i18n/utils";

const t = useTranslations();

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
  /** A post hosted here: its link preview says article, where every other page says website. */
  readonly article?: boolean | undefined;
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
  description: copy.lede,
  current: currentOf(path),
  ...extra,
});

/**
 * Studio's place pages, from the albums' places as they are now: the places come
 * from uploaded photos, so they're worked out each time rather than kept.
 */
const placeRoutes = (): PageMeta[] =>
  countriesOf().flatMap((c): PageMeta[] => {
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
  });

/** Every page built with the site's layout, in site-map order. */
export const routes: readonly PageMeta[] = [
  fromCopy("", pageCopy("home"), { home: true, description: undefined }),
  fromCopy("professional/", pageCopy("professional")),
  ...["software", "research", "speaking"].map((p) => fromCopy(`professional/${p}/`, pageCopy(p))),
  fromCopy("lab/projects/", pageCopy("projects")),
  ...labProjects().map((w): PageMeta => ({
    path: entryPath.project(w.slug),
    title: w.title,
    description: w.desc,
    current: "lab/projects/",
    image: w.img ?? "",
  })),
  fromCopy("lab/recipes/", pageCopy("recipes")),
  ...recipes.map((r): PageMeta => ({
    path: entryPath.recipe(r.slug),
    title: r.title,
    description: r.line,
    current: "lab/projects/",
    image: r.image ?? "",
  })),
  // Out of the sitemap and search while it lists none.
  fromCopy("lab/experiments/", pageCopy("experiments"), { noindex: experiments.length === 0 }),
  ...experiments.map((e): PageMeta => ({
    path: entryPath.experiment(e.slug),
    title: e.title,
    description: e.summary ?? e.question,
    current: "lab/projects/",
    image: e.image ?? "",
  })),
  fromCopy("studio/", pageCopy("studio")),
  // The map is Studio's second tab, with its own name where a search lists the two.
  fromCopy("studio/map/", pageCopy("studio"), {
    title: t("map.pageTitle"),
    description: t("map.pageDescription"),
  }),
  ...placeRoutes(),
  ...content.studio.map((s): PageMeta => ({
    path: workPath(s),
    title: s.title,
    description: workDescription(s),
    current: "studio/",
    // An album of a film alone previews the film's poster, as its card shows it.
    image: s.photos[0] ?? (s.film ? posterKey(s.film.key) : ""),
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
      description: p.summary,
      current: "blog/",
      image: p.img ?? "",
      canonical: p.firstRan?.url,
      article: true,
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
  // The terms a client's photos carry: linked from each gallery and written into its files.
  fromCopy("studio/clients/terms/", pageCopy("client-terms"), { noindex: true }),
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
 * The links in pages' words that go to no page of the site: in each album's, project's, recipe's
 * and hosted post's intro, sections and blocks. Each line names the page document.
 *
 * @param layouts The pages' layouts, by page path.
 * @param have The site's pages, by path inside the site (`studio/`).
 */
export const linkIssues = (
  layouts: Iterable<readonly [string, Pick<PageLayout, "top" | "intro" | "sections" | "blocks">]>,
  have: Iterable<string> = routes.map((r) => r.path),
): string[] => {
  const pages = new Set([...have].map((p) => p.replace(/^\/+|\/+$/g, "")));
  return [...layouts].flatMap(([path, layout]) =>
    pageIssues(
      { top: undefined, intro: layout.intro, sections: layout.sections, blocks: layout.blocks },
      // Only links: what the document names in its record was checked as the content loaded.
      { items: [], pageExists: (to) => pages.has(to) },
    )
      .filter((line) => line.includes("goes to no page"))
      .map((line) => `${path}/page.yaml: ${line}`),
  );
};

/**
 * Stops the build on a link in pages' words to no page of the site, naming each. Given `report`,
 * as the dev server is, it hands them on instead, so a link to a page not written yet costs only
 * the page whose words hold it.
 *
 * @param layouts The pages' layouts, by page path.
 * @param have The site's pages, by path inside the site.
 * @param report Where to hand the links on to, in place of stopping.
 * @throws ContentError, one line per link, when there is no `report`.
 */
export const checkLinks = (
  layouts: Parameters<typeof linkIssues>[0],
  have?: Parameters<typeof linkIssues>[1],
  report?: Report,
): void => {
  const broken = linkIssues(layouts, have);
  if (broken.length === 0) return;
  const error = new ContentError("src/content/", broken);
  if (!report) throw error;
  report(error);
};

checkLinks(
  [
    ...pageLayouts(),
    ...recipes.flatMap((r) => (r.layout ? [[`lab/recipes/${r.slug}`, r.layout] as const] : [])),
    ...experiments.map((e) => [`lab/experiments/${e.slug}`, e.layout] as const),
  ],
  undefined,
  // A fresh list each time the dev server runs this, so a fixed link clears its page.
  DEV_SERVER ? reportByPage("links") : undefined,
);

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

/** The indexable paths, for the sitemap and llms.txt: no private page and none marked noindex. */
export const publicPaths = (): string[] =>
  routes.filter((r) => !r.noindex && !unlisted(r.path)).map((r) => r.path);
