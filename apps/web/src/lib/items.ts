// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Content records as list items (src/lib/list.ts): each kind's card, the words search matches and
 * the values its filters read.
 *
 * @module
 */

import { useTranslations } from "../i18n/utils";
import { ownPicture, placeholder, placeholderTurns, projectSet } from "./card-art";
import { fillSlots } from "./fill";
import {
  content,
  experiments,
  labProjects,
  type Experiment,
  type Post,
  type Project,
  type Recipe,
  type Work,
} from "./content";
import { entryPath, repoName, yearOf } from "./entries";
import { postRole } from "./roles";
import type { PageContext } from "./html";
import { plain } from "./html";
import type { Filter, ListItem, OwnSort, SortKey } from "./list";
import { citesOf, compact, starsOf } from "./metrics";

const t = useTranslations();

/** Words for a list's values, by value: a filter's labels, such as `{ talk: "Talks" }`. */
type Words = Readonly<Record<string, string>>;

/** A param's labels from a page's filter rows. */
export const wordsOf = (filters: readonly Filter[], param: string): Record<string, string> =>
  Object.fromEntries(filters.filter(([p]) => p === param).map(([, v, label]) => [v, label]));

/**
 * A place under a sort that groups by a fixed list of values, the first listed highest and any
 * value the list lacks last.
 *
 * @param rank Its place within its group.
 */
export const byList = (
  order: readonly string[],
  value: string,
  words: Words,
  rank: number,
): SortKey => ({
  // A value the list lacks goes under every listed one.
  group: order.includes(value) ? order.length - order.indexOf(value) : 0,
  label: words[value] ?? value,
  rank,
});

/**
 * A place under a count sort: in the highest band its count reaches, most first within it.
 *
 * @param bands The bands' floors, highest first; below the last is "fewer".
 * @param band The heading of a band, with `{n}`; `few` heads the counts under every band.
 */
export const byCount = (
  n: number,
  bands: readonly number[],
  band: string,
  few: string,
): SortKey => {
  const floor = bands.find((b) => n >= b);
  const last = bands.at(-1) ?? 0;
  return {
    group: floor ?? 0,
    label:
      floor === undefined
        ? fillSlots(few, { n: compact(last) })
        : fillSlots(band, { n: compact(floor) }),
    rank: -n,
  };
};

/** Software's own sort. */
export const STARS_SORT: OwnSort = {
  id: "stars",
  label: t("sort.stars"),
  phrase: t("sort.starsFirst"),
};
/** Research's own sort. */
export const CITED_SORT: OwnSort = {
  id: "cited",
  label: t("sort.cited"),
  phrase: t("sort.citedFirst"),
};
/** Speaking's own sort. */
export const KIND_SORT: OwnSort = {
  id: "kind",
  label: t("sort.kind"),
  phrase: t("sort.kindFirst"),
};
/** Lab projects' own sort. */
export const TYPE_SORT: OwnSort = {
  id: "type",
  label: t("sort.type"),
  phrase: t("sort.typeFirst"),
};
/** Recipes' own sort, which the list opens on, keeping what each course is made of. */
export const COURSE_SORT: OwnSort = {
  id: "course",
  label: t("sort.course"),
  phrase: t("sort.courseFirst"),
  subs: true,
  first: true,
};
/** Studio's own sort. */
export const PLACE_SORT: OwnSort = {
  id: "place",
  label: t("sort.place"),
  phrase: t("sort.placeFirst"),
};
/** Blog's own sort. */
export const TOPIC_SORT: OwnSort = {
  id: "topic",
  label: t("sort.topic"),
  phrase: t("sort.topicFirst"),
};

/** The bands of the Most stars and Most cited sorts. */
const STAR_BANDS = [10_000, 1000, 100] as const;
const CITE_BANDS = [100, 50, 10] as const;

/** Each role's or school's organization by id, and mine for work on my own: "Built at" filter options. */
export const roleFilters = (ids: readonly string[]): Filter[] =>
  [...new Set(ids)].map((id): Filter => [
    "role",
    id,
    [...content.roles, ...content.education].find((r) => r.id === id)?.title ?? t("filter.ownWork"),
  ]);

/** The kind facet value of software that isn't open source. */
const NOT_PUBLIC = "not-public";

/** Software as list items, each under the year I started it, closed-source ones too. */
export const softwareItems = (): ListItem[] => {
  return content.software.map((r) => {
    const { owner, name } = repoName(r);
    return {
      card: { kind: "repo", repo: r },
      year: yearOf(r.date),
      name,
      text: `${owner} ${name} ${r.summary} ${r.lang ?? ""} ${r.tags.join(" ")}`,
      facets: {
        status: [r.status],
        kind: r.closed ? [r.kind, NOT_PUBLIC] : [r.kind],
        role: [r.org],
        ...(r.lang && { lang: [r.lang] }),
      },
      own: byCount(starsOf(r) ?? 0, STAR_BANDS, t("sort.starBand"), t("sort.starFew")),
    } satisfies ListItem;
  });
};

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
export const researchItems = (): ListItem[] =>
  content.research.map((p) => ({
    card: { kind: "paper", paper: p },
    year: yearOf(p.date),
    name: plain(p.title),
    text: `${plain(p.title)} ${plain(p.authors)} ${p.venue} ${p.tags.join(" ")}`,
    facets: { kind: [rsKind(p)], topic: p.tags, role: [p.org] },
    own: byCount(citesOf(p) ?? 0, CITE_BANDS, t("sort.citeBand"), t("sort.citeFew")),
  }));

/**
 * Talks as list items.
 *
 * @param kinds The kinds' words, by kind, for the By kind sort's headings.
 */
export const talkItems = (kinds: Words = {}): ListItem[] =>
  content.talks.map((k, i) => ({
    card: { kind: "talk", talk: k },
    year: yearOf(k.date),
    name: k.title,
    text: `${k.title} ${k.venue} ${k.tags.join(" ")}`,
    facets: { kind: k.tags, role: [k.org], ...(k.slides ? { slides: ["with-slides"] } : {}) },
    own: byList(Object.keys(kinds), k.tags[0] as string, kinds, i),
    priority: k.priority,
  }));

/** A project's parts beyond its first: its plans and its code, shown on its one page. */
export const projectParts = (w: Project): Project[] =>
  content.projects.filter((o) => o.slug === w.slug && o.sub !== w.sub);

/** The badges of a project still being made, which the time sort lists first. */
const IN_THE_WORKS = new Set(["In progress", "Coming soon"]);

/**
 * Lab's projects as list items: under time, those still being made come first, as In the works.
 *
 * @param types The types' words, by type, for the By type sort's headings.
 * @param works The words for the In the works group.
 */
export const projectItems = (
  list: readonly Project[] = labProjects(),
  types: Words = {},
  works = "",
): ListItem[] =>
  list.map((w, i) => {
    const parts = [w, ...projectParts(w)];
    // With plans means plans to open now: a link, a file of its own or files to download. Plans
    // still to come ("soon") don't count, or the filter would show only projects with none.
    const plans = parts.some(
      (p) =>
        p.sub === "designs" &&
        ((p.plans !== undefined && p.plans !== "soon") ||
          Boolean(p.files) ||
          (p.downloads?.length ?? 0) > 0),
    );
    const badge = w.badge ?? t("lab.finished");
    return {
      card: { kind: "project", project: w },
      year: w.year,
      name: w.title,
      text: `${w.title} ${w.desc} ${w.tags.join(" ")}`,
      facets: {
        type: [w.type],
        tag: w.tags,
        status: [badge],
        ...(plans ? { plans: ["with-plans"] } : {}),
      },
      ...(IN_THE_WORKS.has(badge) && { time: { group: 9999, label: works } }),
      own: byList(Object.keys(types), w.type, types, i),
      priority: w.priority,
    };
  });

/**
 * Recipes as list items: by course, and within a course by group (what it's made of) when a recipe
 * has one.
 *
 * @param courses The courses in order, from the labels file.
 * @param groups The groups in order, from the labels file.
 * @param words The page's words for the courses and groups, by label.
 */
export const recipeItems = (
  list: readonly Recipe[],
  courses: readonly string[],
  groups: readonly string[] = [],
  words: Words = {},
): ListItem[] => {
  const art = recipeArt(list, courses, groups);
  return list.map((r, i) => ({
    card: { kind: "recipe", recipe: r, art: art.get(r.slug) },
    year: r.year,
    name: r.title,
    ...(r.group && { sub: { label: words[r.group] ?? r.group, rank: groups.indexOf(r.group) } }),
    text: `${r.title} ${r.course} ${r.cuisine ?? ""} ${r.tags.join(" ")} ${r.diet.join(" ")} ${r.ingredients.map((x) => x.name).join(" ")}`,
    facets: { course: [r.course], tag: r.tags, diet: r.diet },
    own: byList(courses, r.course, words, i),
    priority: r.priority,
  }));
};

/** Each course's three animated drawings, which its recipe cards without a photo take turns showing. */
export const RECIPE_ART = {
  main: ["rec-pot", "mn-carve", "mn-burger"],
  side: ["sd-sheet", "sd-mash", "sd-col"],
  salad: ["sl-bowl", "sl-bottle", "sl-spin"],
  bread: ["br-loaf", "br-bowl", "br-bag"],
  starter: ["st-dip", "st-skew", "st-tart"],
  sauce: ["sc-jar", "sc-blend", "sc-ladle"],
  breakfast: ["bk-skillet", "bk-toast", "bk-pancake"],
  dessert: ["ds-cake", "ds-pipe", "ds-cone"],
  drink: ["dr-shaker", "dr-glass", "dr-pour"],
} as const satisfies Record<string, readonly [string, string, string]>;

/** A course's drawings; a course with none of its own takes the mains'. */
export const courseArt = (course: string): readonly string[] =>
  course in RECIPE_ART ? RECIPE_ART[course as keyof typeof RECIPE_ART] : RECIPE_ART.main;

/** Whether a recipe has a photo of its own (not the placeholder that stands in for one). */
export const hasRecipePhoto = (r: Pick<Recipe, "image">): boolean =>
  r.image !== undefined && content.media.images.some((m) => m.key === r.image && !m.placeholder);

/**
 * Which drawing each recipe without a photo shows: one of its course's three, taking turns in the
 * order the cards sit on the page (by course, then sub-group), so cards side by side differ.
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
  const seen = new Map<string, number>();
  return new Map(
    order.map((r) => {
      const n = seen.get(r.course) ?? 0;
      seen.set(r.course, n + 1);
      return [r.slug, courseArt(r.course)[n % 3] as string];
    }),
  );
};

/**
 * Studio works as list items.
 *
 * @param regions The regions' words, by region, in order, for the By place sort's headings.
 */
export const studioItems = (
  list: readonly Work[] = content.studio,
  regions: Words = {},
): ListItem[] =>
  list.map((s, i) => ({
    card: { kind: "studio", work: s },
    year: s.year,
    name: s.title,
    text: `${s.title} ${s.place} ${s.region}`,
    facets: { region: [s.region] },
    own: byList(Object.keys(regions), s.region, regions, i),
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

/**
 * Posts as list items.
 *
 * @param topics The topics' words, by sub-section, in order, for the By topic sort's headings.
 */
export const postItems = (list: readonly Post[] = content.posts, topics: Words = {}): ListItem[] =>
  list.map((p, i) => ({
    card: { kind: "post", post: p },
    year: Number(p.date.slice(0, 4)),
    name: p.title,
    text: `${p.title} ${p.section} ${p.sub} ${p.source ?? ""}`,
    facets: { section: [p.section], sub: [p.sub], role: [postRole(p) ?? []].flat() },
    own: byList(Object.keys(topics), p.sub, topics, i),
  }));

/** Each talk without a picture of its own (no recording and no title slide), by its id. */
const TALK_ART = (): Map<string, string> =>
  placeholderTurns(
    content.talks.filter((k) => !k.yt && !k.img).map((k) => k.id),
    "talk",
  );

/**
 * The drawing a talk card shows when the talk has no recording or picture of its own.
 *
 * @param id The talk's id.
 */
export const talkArt = (id: string): string => TALK_ART().get(id) ?? placeholder("talk", 0);

/**
 * The drawing a project's page shows beside its title while it has no photo yet: one of the plan
 * set's three, taking turns in the order the projects are listed.
 *
 * @param slug The project's slug.
 */
export const planArt = (slug: string): string =>
  placeholderTurns(
    labProjects()
      .filter((p) => !ownPicture(p.img))
      .map((p) => p.slug),
    "plan",
  ).get(slug) ?? placeholder("plan", 0);

/**
 * The drawing a Lab project card shows when the project has no picture of its own yet: one of its kind's three
 * (woodworking, 3D printing, or electronics), taking turns in the order Lab lists them.
 *
 * @param w The project as Lab lists it (its first part).
 */
export const projectArt = (w: Pick<Project, "slug" | "type">): string =>
  placeholderTurns(
    labProjects()
      .map((p, i) => ({ p, i, works: IN_THE_WORKS.has(p.badge ?? "") ? 1 : 0 }))
      // Lab's own order: what's in the works first, then newest first.
      .toSorted((a, b) => b.works - a.works || b.p.year - a.p.year || a.i - b.i)
      .filter(({ p }) => !ownPicture(p.img) && p.type === w.type)
      .map(({ p }) => p.slug),
    projectSet(w.type),
  ).get(w.slug) ?? placeholder(projectSet(w.type), 0);

/**
 * Lab's experiments as list items: small cards, each its status and year over its title, filtered
 * by status.
 *
 * @param ctx The list page, for its links.
 * @param list The experiments (for tests).
 */
export const experimentItems = (
  ctx: PageContext,
  list: readonly Experiment[] = experiments,
): ListItem[] =>
  list.map((e) => ({
    card: {
      kind: "small",
      card: {
        href: ctx.href(entryPath.experiment(e.slug)),
        eye: `${e.status} · ${e.year}`,
        title: e.title,
      },
    },
    year: e.year,
    name: e.title,
    text: plain([e.title, e.summary, e.question, ...e.tags].filter(Boolean).join(" ")),
    facets: { status: [e.status], tag: e.tags },
  }));
