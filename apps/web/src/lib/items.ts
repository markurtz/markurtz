// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Content records as list items (src/lib/list.ts): each kind's card, the words search matches and
 * the values its filters read.
 *
 * @module
 */

import { useTranslations } from "../i18n/utils";
import {
  postExternal,
  postUrl,
  repoUrl,
  researchLink,
  talkWhen,
  stPlace,
  venueOf,
  projectSmall,
} from "./cards";
import { content, workPath, type Post, type Project, type Recipe, type Work } from "./content";
import { month, plain, type PageContext } from "./html";
import type { ListItem } from "./list";

const t = useTranslations();

/** The kind facet value of software that isn't open source. */
export const NOT_PUBLIC = "not-public";

/** Software as list items; a closed-source project goes in its own group. */
export const softwareItems = (): ListItem[] =>
  content.software.map((r) => ({
    card: { kind: "repo", repo: r },
    compact: {
      kind: "compact",
      card: {
        href: repoUrl(r),
        eye: `${r.owner} · ${r.role}`,
        title: r.name,
        iconName: "code",
        logo: r.logo === "none" ? undefined : r.logo,
        external: true,
      },
    },
    year: r.year,
    text: `${r.owner} ${r.name} ${r.desc} ${r.lang ?? ""} ${r.tags.join(" ")}`,
    facets: {
      status: [r.status],
      kind: r.closed ? [r.kind, NOT_PUBLIC] : [r.kind],
      role: [r.org],
    },
    pinned: r.pin,
    closed: r.closed,
  }));

/** Research kinds for the filters: patents, student reports, preprints (arXiv) and conference papers. */
const rsKind = (p: { kind: string; venue: string }): string =>
  p.kind === "Patent"
    ? "patent"
    : p.kind === "Report"
      ? "report"
      : p.venue === "arXiv"
        ? "preprint"
        : "conference";

/** Papers and patents as list items. */
export const researchItems = (ctx: PageContext): ListItem[] =>
  content.research.map((p) => ({
    card: { kind: "paper", paper: p },
    compact: {
      kind: "compact",
      card: {
        href: researchLink(ctx, p)?.href ?? `#${p.id}`,
        eye: [venueOf(p), p.kind === "Patent" ? String(p.year) : ""].filter(Boolean).join(" · "),
        title: plain(p.title),
        iconName: "file",
        external: researchLink(ctx, p)?.external ?? false,
      },
    },
    year: p.year,
    text: `${plain(p.title)} ${plain(p.authors)} ${p.venue} ${p.tags.join(" ")}`,
    facets: { kind: [rsKind(p)], topic: p.tags, role: [p.org] },
    pinned: p.pin,
  }));

/** Talks as list items. */
export const talkItems = (): ListItem[] =>
  content.talks.map((k) => ({
    card: { kind: "talk", talk: k },
    compact: {
      kind: "compact",
      card: {
        href: `#${k.id}`,
        eye: `${k.venue} · ${talkWhen(k)}`,
        title: k.title,
        iconName: "mic",
      },
    },
    year: k.year,
    text: `${k.title} ${k.venue} ${k.tags.join(" ")}`,
    facets: { kind: k.tags, role: [k.org], ...(k.slides ? { slides: ["with-slides"] } : {}) },
    priority: k.priority,
  }));

/** Lab's projects, one each: a project shows as its first part (its build, else its plans, else its code). */
export const labProjects = (): Project[] => content.projects.filter((w) => w.sub === w.views[0]);

/** A project's parts beyond its first: its plans and its code, shown on its one page. */
export const projectParts = (w: Project): Project[] =>
  content.projects.filter((o) => o.slug === w.slug && o.sub !== w.sub);

/** Lab's projects as list items. */
export const projectItems = (
  ctx: PageContext,
  list: readonly Project[] = labProjects(),
): ListItem[] =>
  list.map((w) => {
    const parts = [w, ...projectParts(w)];
    const plans = parts.some((p) => p.sub === "designs");
    return {
      card: { kind: "project", project: w },
      compact: { kind: "small", card: projectSmall(ctx, w) },
      small: true,
      year: w.year,
      text: `${w.title} ${w.desc} ${w.tags.join(" ")}`,
      facets: {
        tag: w.tags,
        status: [w.badge ?? "Finished"],
        ...(plans ? { plans: ["with-plans"] } : {}),
      },
      priority: w.priority,
    };
  });

/**
 * Recipes as list items, grouped by course, and within a course by group (what it's made of) when
 * a recipe has one.
 *
 * @param courses The courses in order, from the labels file.
 * @param groups The groups in order, from the labels file.
 * @param words The page's words for the groups, by label.
 */
export const recipeItems = (
  ctx: PageContext,
  list: readonly Recipe[],
  courses: readonly string[],
  groups: readonly string[] = [],
  words: Readonly<Record<string, string>> = {},
): ListItem[] => {
  const art = recipeArt(list, courses, groups);
  return list.map((r) => ({
    card: { kind: "recipe", recipe: r, art: art.get(r.slug) },
    compact: {
      kind: "compact",
      card: {
        href: ctx.href(`lab/recipes/${r.slug}/`),
        eye: r.course,
        title: r.title,
        iconName: "recipes",
      },
    },
    // Courses take the place of years: the first course is the highest, so it comes first.
    year: COURSE_TOP - courses.indexOf(r.course),
    ...(r.group && { sub: { label: words[r.group] ?? r.group, rank: groups.indexOf(r.group) } }),
    text: `${r.title} ${r.course} ${r.cuisine ?? ""} ${r.tags.join(" ")} ${r.diet.join(" ")} ${r.ingredients.map((i) => i.name).join(" ")}`,
    facets: { course: [r.course], tag: r.tags, diet: r.diet },
    priority: r.priority,
  }));
};

/** The animated drawings recipe cards without a photo take turns showing, in this order. */
export const RECIPE_ART = ["rec-pot", "rec-grinder", "rec-whisk"] as const;

/** Whether a recipe has a photo of its own (not the placeholder that stands in for one). */
export const hasRecipePhoto = (r: Pick<Recipe, "image">): boolean =>
  r.image !== undefined && content.media.images.some((m) => m.key === r.image && !m.placeholder);

/**
 * Which drawing each recipe without a photo shows: they take turns in the order the cards sit on
 * the page (by course, then sub-group), so cards side by side show different ones.
 *
 * @returns Each such recipe's drawing, by its slug.
 */
export const recipeArt = (
  list: readonly Recipe[],
  courses: readonly string[],
  groups: readonly string[] = [],
): Map<string, string> => {
  const rank = (r: Recipe): number => (r.group ? groups.indexOf(r.group) : -1);
  const order = list
    .filter((r) => !hasRecipePhoto(r))
    .toSorted((a, b) => courses.indexOf(a.course) - courses.indexOf(b.course) || rank(a) - rank(b));
  return new Map(order.map((r, i) => [r.slug, RECIPE_ART[i % RECIPE_ART.length] as string]));
};

/** The number the first course stands for in a recipe timeline. */
export const COURSE_TOP = 100;

/** Studio works as list items. */
export const studioItems = (ctx: PageContext, list: readonly Work[] = content.studio): ListItem[] =>
  list.map((s) => ({
    card: { kind: "studio", work: s },
    compact: {
      kind: "compact",
      card: {
        href: ctx.href(workPath(s)),
        eye: `${stPlace(s)} · ${s.shown ?? s.year}`,
        title: s.title,
        iconName: s.film || s.yt ? "film" : "camera",
      },
    },
    year: s.year,
    text: `${s.title} ${s.place} ${s.region}`,
    facets: { region: [s.region] },
    priority: s.priority,
  }));

/** Blog's three lists, in the switch's order. */
export const BLOG_LISTS = ["posts", "explainers", "notes"] as const;
/** One of Blog's lists. */
export type BlogList = (typeof BLOG_LISTS)[number];

/** The list a post sits in: Posts unless it says otherwise. */
export const blogListOf = (p: Pick<Post, "list">): BlogList => p.list ?? "posts";

/** A Blog list's address: Posts at `blog/`, the others under it. */
export const blogListPath = (l: BlogList): string => (l === "posts" ? "blog/" : `blog/${l}/`);

/** The posts in one of Blog's lists, newest first. */
export const postsIn = (l: BlogList, list: readonly Post[] = content.posts): Post[] =>
  list.filter((p) => blogListOf(p) === l);

/** Posts as list items. */
export const postItems = (ctx: PageContext, list: readonly Post[] = content.posts): ListItem[] =>
  list.map((p) => ({
    card: { kind: "post", post: p },
    compact: {
      kind: "compact",
      card: {
        href: postUrl(ctx, p),
        // An external post always names its source (the schema needs one).
        eye: `${month(p.date)} · ${p.hosted ? t("post.here") : (p.source as string)}`,
        title: p.title,
        iconName: "pen",
        external: postExternal(p),
      },
    },
    year: Number(p.date.slice(0, 4)),
    text: `${p.title} ${p.section} ${p.sub} ${p.source ?? ""}`,
    facets: { section: [p.section], sub: [p.sub] },
    pinned: p.pin,
  }));
