// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Pieces the page functions share, ported from the mock's `scripts/build.mjs`: the page result,
 * the home card and its rows, the blog strips, the list normalizers and Studio item addresses.
 *
 * @module
 */

import {
  cap,
  compactCard,
  postEntry,
  postUrl,
  projectCard,
  repoCard,
  researchEntry,
  SECTION,
  smallCard,
  stLine,
  stPlace,
  studioCard,
  talkCard,
  TIER,
  wf,
} from "../components/cards";
import type { ListItem } from "../components/list";
import { btn, more, section } from "../components/page-header";
import { absolute } from "../config";
import {
  content,
  paperById,
  postByKey,
  projectBySlug,
  repoById,
  talkById,
  workBySlug,
  type Post,
  type Project,
  type Work,
} from "../content";
import { esc, icon, month, plain, type PageContext } from "../html";

/** What a page function returns: the body and what the head needs. */
export interface Page {
  /** The page title; the home page uses the site name alone. */
  readonly title: string;
  /** The meta description. */
  readonly description?: string;
  /** The menu entry to mark as current, such as `professional/`. */
  readonly current?: string;
  /** The main content, as HTML. */
  readonly body: string;
  /** Keep the page out of search engines. */
  readonly noindex?: boolean;
  /** The home page: website type, site name title, Person data. */
  readonly home?: boolean;
  /** The photo the page is about, for its link preview. */
  readonly image?: string;
  /** The preview image's alternative text. */
  readonly imageAlt?: string;
  /** The film the page is about, for its link preview. */
  readonly film?: { readonly key: string } | null;
  /** The page shows one photo or film that others can embed, so it lists the oEmbed endpoint (N-144). */
  readonly oembed?: boolean;
}

/** A generated cover from the imagery set (media/art/covers), for the cards that link to a section page. */
export const artCover = (ctx: PageContext, key: string): string =>
  `<img src="${ctx.asset(`media/art/covers/${key}.svg`)}" width="640" height="384" alt="" loading="lazy" decoding="async">`;

/** The home page's shared card: 16:9 media with a type pill, a one-line eyebrow and a two-line title. */
const hc = ({
  href,
  media,
  eye,
  title,
  tag = "",
  play = false,
  external = false,
}: {
  href: string;
  media: string;
  eye: string;
  title: string;
  tag?: string;
  play?: boolean;
  external?: boolean;
}): string => `<article class="card hm-c">
  <div class="hm-m">${media}${play ? `<span class="hm-play">${icon("play")}</span>` : ""}${tag ? `<span class="hm-tag">${tag}</span>` : ""}</div>
  <div class="hm-b"><p class="eyebrow">${esc(eye)}</p><h3 class="hm-t"><a class="stretch" href="${href}"${external ? ' rel="noopener"' : ""}>${esc(title)}</a></h3></div>
</article>`;

const shortDate = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const ROW = "(min-width: 960px) 25vw, (min-width: 640px) 50vw, 100vw";

/** The home card for each kind of record, by id. */
export const homeCards = {
  software: (ctx: PageContext, id: string, i: number): string => {
    const r = repoById(id);
    return hc({
      href: ctx.href(`professional/software/#${r.id}`),
      media: artCover(ctx, `software-${(i % 3) + 1}`),
      tag: r.lang,
      eye: `${r.owner} · ${r.role}`,
      title: r.name,
    });
  },
  talk: (ctx: PageContext, id: string): string => {
    const k = talkById(id);
    return hc({
      href: ctx.href(`professional/speaking/#${k.id}`),
      media: ctx.img(`yt-${k.yt}`, { sizes: ROW }),
      play: true,
      eye: `${TIER[k.tier]} · ${k.year}`,
      title: k.title,
    });
  },
  paper: (ctx: PageContext, id: string, i: number): string => {
    const p = paperById(id);
    return hc({
      href: ctx.href(`professional/research/#${p.id}`),
      media: artCover(ctx, `research-${(i % 3) + 1}`),
      tag: p.kind,
      eye: `${p.kind === "Patent" ? "Granted patent" : p.venue}${p.cites ? ` · ${p.cites} citations` : ""}`,
      title: plain(p.title),
    });
  },
  project: (ctx: PageContext, slug: string): string => {
    const w = projectBySlug(slug);
    return hc({
      href: ctx.href(`workshop/${w.sub}/${w.slug}/`),
      media: w.img ? ctx.img(w.img, { sizes: ROW }) : "",
      tag: w.badge ?? "",
      eye: `${cap(w.sub)} · ${wf(w, "year")}`,
      title: wf(w, "title"),
    });
  },
  studio: (ctx: PageContext, slug: string): string => {
    const s = workBySlug(slug);
    const first = s.photos[0] as string;
    return hc({
      href: ctx.href(`studio/${s.slug}/`),
      media: ctx.img(first, { sizes: ROW }),
      tag: s.film ? `${icon("play")} Film` : "",
      eye: stLine(s),
      title: s.title,
    });
  },
  post: (ctx: PageContext, key: string, i: number): string => {
    const p = postByKey(key);
    return hc({
      href: postUrl(ctx, p),
      external: !p.hosted,
      media: p.img ? ctx.img(p.img, { sizes: ROW }) : artCover(ctx, `blog-${(i % 3) + 1}`),
      tag: p.hosted ? "" : `${esc(p.source)} ${icon("arrow-up-right")}`,
      eye: `${SECTION[p.section]} · ${shortDate(p.date)}`,
      title: p.title,
    });
  },
} as const;

/** Four home cards in a row. */
export const homeRow = (
  ctx: PageContext,
  kind: keyof typeof homeCards,
  keys: readonly string[],
): string =>
  `<ul class="view hm-row hm-row4" role="list">${keys.map((k, i) => `<li>${homeCards[kind](ctx, k, i)}</li>`).join("")}</ul>`;

/** A post's key for lookups: its slug, or its title when it is external. */
export const postKey = (p: Post): string => p.slug ?? p.title;

/** Posts newest first. */
const newest = (list: readonly Post[]): Post[] =>
  [...list].toSorted((a, b) => b.date.localeCompare(a.date));

/** Blog strip on Professional pages: the section's posts first (the page's own sub-section first), then the newest from elsewhere. */
export const postStrip = (ctx: PageContext, key: string, sub = ""): string => {
  const mine = content.posts.filter((p) => p.section === key);
  const list = [
    ...mine.filter((p) => !sub || p.sub === sub),
    ...mine.filter((p) => sub && p.sub !== sub),
    ...newest(content.posts.filter((p) => p.section !== key)),
  ].slice(0, 4);
  return section({
    id: "strip-h",
    title: "Written between projects",
    cls: "section--tint",
    link: more(ctx.href("blog/"), "See all posts"),
    body: homeRow(ctx, "post", list.map(postKey)),
  });
};

/** Blog strip on Workshop pages: workshop posts first, then the newest from elsewhere. */
export const wsStrip = (ctx: PageContext): string => {
  const list = [
    ...content.posts.filter((p) => p.section === "workshop"),
    ...newest(content.posts.filter((p) => p.section !== "workshop")),
  ].slice(0, 4);
  return section({
    id: "strip-h",
    title: "Written between projects",
    cls: "section--tint",
    link: more(ctx.href("blog/"), "See all posts"),
    body: homeRow(ctx, "post", list.map(postKey)),
  });
};

/** Header buttons: a contact button worded for the page, then one page-specific button. */
export const workWith = (second: string, label = "Work with me"): string =>
  `${btn("#contact", label, "primary", "arrow-right")}${second}`;

/* ---------- normalizers: content records into list-template items ---------- */

/** Software as list items. */
export const softwareItems = (ctx: PageContext): ListItem[] =>
  content.software.map((r) => ({
    render: (id) => repoCard(r, id),
    renderCompact: () =>
      compactCard(ctx, {
        href: `https://github.com/${r.owner}/${r.name}`,
        eye: `${r.owner} · ${r.role}`,
        title: r.name,
        iconName: "code",
        external: true,
      }),
    year: r.year,
    text: `${r.owner} ${r.name} ${r.desc} ${r.lang} ${r.tags.join(" ")}`,
    facets: { status: [r.status], kind: [r.kind], role: [r.org] },
    pinned: r.pin,
  }));

/** Earlier work that isn't open source: one stand-in card in its own group until Mark names the projects. */
const closedRepo = `<article class="card repo repo--closed"><div class="repo-top"><span class="repo-icon">${icon("lock")}</span><h3 class="repo-name">[confirm: project]</h3><span class="badge">Not public</span></div><p class="repo-desc">[confirm: one line]</p><p class="repo-foot"><span>[confirm: where]</span></p></article>`;

/** The closed-source stand-in as a list item. */
export const closedItems = (): ListItem[] => [
  {
    render: () => closedRepo,
    year: 0,
    text: "not public earlier work",
    facets: { kind: ["not-public"] },
    closed: true,
  },
];

/** Research kinds for the filters: patents, preprints (arXiv) and conference papers. */
const rsKind = (p: { kind: string; venue: string }): string =>
  p.kind === "Patent" ? "patent" : p.venue === "arXiv" ? "preprint" : "conference";

/** Papers and patents as list items. */
export const researchItems = (ctx: PageContext): ListItem[] =>
  content.research.map((p) => ({
    render: (id) => researchEntry(p, id),
    renderCompact: () =>
      compactCard(ctx, {
        href: p.links[0]?.url ?? `#${p.id}`,
        eye: p.kind === "Patent" ? `Granted patent · ${p.year}` : p.venue,
        title: plain(p.title),
        iconName: "file",
        external: Boolean(p.links[0]),
      }),
    year: p.year,
    text: `${plain(p.title)} ${plain(p.authors)} ${p.venue} ${p.tags.join(" ")}`,
    facets: { kind: [rsKind(p)], topic: p.tags, role: [p.org] },
    pinned: p.pin,
  }));

/** Talks as list items. */
export const talkItems = (ctx: PageContext): ListItem[] =>
  content.talks.map((k) => ({
    render: (id) => talkCard(ctx, k, id),
    renderCompact: () =>
      compactCard(ctx, {
        href: `#${k.id}`,
        eye: `${k.venue} · ${k.year}`,
        title: k.title,
        iconName: "mic",
      }),
    pinned: k.featured,
    year: k.year,
    text: `${k.title} ${k.venue} ${k.tags.join(" ")}`,
    facets: { kind: k.tags, role: [k.org] },
  }));

/** A workshop project as a small card: section and year (or its badge), then the title. */
export const wsSmall = (ctx: PageContext, w: Project): string =>
  smallCard(ctx, {
    href: ctx.href(`workshop/${w.sub}/${w.slug}/`),
    eye: `${cap(w.sub)} · ${w.badge ?? wf(w, "year")}`,
    title: wf(w, "title"),
  });

/** Workshop projects as list items. */
export const workshopItems = (
  ctx: PageContext,
  list: readonly Project[] = content.workshop,
): ListItem[] =>
  list.map((w) => ({
    render: (id) => projectCard(ctx, w, id),
    renderCompact: () => wsSmall(ctx, w),
    small: true,
    year: w.year,
    text: `${w.title} ${w.desc} ${w.tags.join(" ")}`,
    facets: { sub: [w.sub], tag: w.tags, status: [w.badge ?? "Finished"] },
    pinned: w.pin,
  }));

/** Studio works as list items. */
export const studioItems = (ctx: PageContext): ListItem[] =>
  content.studio.map((s) => ({
    render: (id) => studioCard(ctx, s, id, { hover: false }),
    renderCompact: () =>
      compactCard(ctx, {
        href: ctx.href(`studio/${s.slug}/`),
        eye: `${stPlace(s)} · ${s.shown ?? s.year}`,
        title: s.title,
        iconName: s.film || s.yt ? "film" : "camera",
      }),
    year: s.year,
    text: `${s.title} ${s.place} ${s.region}`,
    facets: { region: [s.region] },
    pinned: s.pin,
  }));

/** Posts as list items. */
export const postItems = (ctx: PageContext): ListItem[] =>
  content.posts.map((p) => ({
    render: () => postEntry(ctx, p),
    renderCompact: () =>
      compactCard(ctx, {
        href: postUrl(ctx, p),
        eye: `${month(p.date)} · ${p.hosted ? "On this site" : (p.source ?? "")}`,
        title: p.title,
        iconName: "pen",
        external: !p.hosted,
      }),
    year: Number(p.date.slice(0, 4)),
    text: `${p.title} ${p.section} ${p.sub} ${p.source ?? ""}`,
    facets: { section: [p.section], sub: [p.sub] },
    pinned: p.pin,
  }));

/* ---------- Studio items: every photo and film has its own page and embed page ---------- */

/** A Studio item: a 1-based photo number, or the work's film. */
export type Which = number | "film";

/** The items a work's pages list, film first. Works shown as a YouTube video have none. */
export const studioItemsOf = (s: Work): Which[] =>
  s.yt ? [] : [...(s.film ? (["film"] as const) : []), ...s.photos.map((_, i) => i + 1)];

/** A Studio item's path inside the site. */
export const itemPath = (s: Work, which: Which): string => `studio/${s.slug}/${which}/`;

/** The public page, embed page and local link for each item of a work, from one page. */
export const itemLinks =
  (ctx: PageContext, s: Work) =>
  (which: Which): { page: string; embed: string; local: string } => ({
    page: absolute(itemPath(s, which)),
    embed: absolute(`embed/${itemPath(s, which)}`),
    local: ctx.href(itemPath(s, which)),
  });

/** The parent link in Studio titles (style B, 2026-11-23). */
export const studioUp = (ctx: PageContext): string =>
  `<a class="ph-up" href="${ctx.href("studio/")}">Studio</a><span class="ph-sep" aria-hidden="true">/</span>`;

/** A Studio work's three-part line. */
export const workKick = (s: Work): string =>
  ["Creator", "Traveler", s.yt || s.film ? "Filmmaker" : "Photographer"].join(" · ");
