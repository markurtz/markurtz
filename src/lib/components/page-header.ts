// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The top of an ordinary page and the section blocks, ported from the mock's `components.mjs`.
 *
 * @module
 */

import { esc, icon, type PageContext } from "../html";

/** The three-part line on pages without a page header (404, link expired, Studio item tops). */
export const kickLine = (text: string): string =>
  `<nav class="ph-trail" aria-label="About this page"><ol role="list"><li><span>${text}</span></li></ol></nav>`;

/** Hero art (media/art/heroes) for each section page; any other page uses the marker k. */
const HERO_ART: Record<string, string> = {
  "professional/": "professional",
  "professional/software/": "software",
  "professional/research/": "research",
  "professional/speaking/": "speaking",
  "workshop/": "workshop",
  "workshop/builds/": "builds",
  "workshop/designs/": "designs",
  "workshop/code/": "code",
  "studio/": "studio",
  "blog/": "blog",
  "about/": "about",
};

/** Every hero art key. */
export const ART_KEYS: ReadonlySet<string> = new Set([...Object.values(HERO_ART), "home"]);

/** A trail entry: a label and the site path it links to (empty for the current page). */
export type Trail = readonly (readonly [string, string])[];

/** What a page header shows. */
export interface PageHeader {
  /** The way up: the last entry with a path becomes the link before the title. */
  readonly trail?: Trail;
  /** The page's three-part line over the title. */
  readonly kicker?: string;
  /** The h1, as HTML. */
  readonly title: string;
  /** The muted line under the title, as HTML. */
  readonly lede?: string;
  /** A small meta line, as HTML. */
  readonly meta?: string;
  /** Hero art key; defaults by page path, then the marker k. */
  readonly art?: string;
  /** Buttons under the text, as HTML. */
  readonly actions?: string;
  /** Extra classes for the header. */
  readonly cls?: string;
}

/**
 * The page header, styled after the share banners: the three-part line, a large title with its
 * parent as a link before it (style B, 2026-11-23), a muted line, and the page's art on the right.
 */
export const pageHeader = (
  ctx: PageContext,
  { trail, kicker, title, lede = "", meta = "", art, actions = "", cls = "" }: PageHeader,
): string => {
  const key = art ?? HERO_ART[ctx.path] ?? "home";
  const crumb = kicker
    ? `<nav class="ph-trail" aria-label="Breadcrumb"><ol role="list"><li><span aria-current="page">${kicker}</span></li></ol></nav>`
    : "";
  const up = trail ? [...trail].toReversed().find(([, to]) => to) : undefined;
  const upB = up
    ? `<a class="ph-up" href="${ctx.href(up[1])}">${esc(up[0])}</a><span class="ph-sep" aria-hidden="true">/</span>`
    : "";
  return `<header class="ph ${cls}">
  <div class="ph-art page-art" data-page-art="${key}" data-page-art-once><img src="${ctx.asset(`media/art/heroes/${key}.svg`)}" width="1920" height="660" alt=""></div>
  <div class="frame">
    <div class="ph-text">
      ${crumb}
      <h1 class="ph-title">${upB}${upB ? `<span class="ph-here">${title}</span>` : title}</h1>
      ${lede ? `<p class="ph-lede">${lede}</p>` : ""}
      ${meta ? `<p class="ph-meta">${meta}</p>` : ""}
      ${actions ? `<div class="actions">${actions}</div>` : ""}
    </div>
  </div>
</header>`;
};

/** The top of an ordinary page; the same as pageHeader. */
export const hero = pageHeader;

/** What a section holds. */
export interface Section {
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  readonly link?: string;
  readonly body: string;
  readonly cls?: string;
}

/** A section with a heading row and an optional "see all" link. */
export const section = ({
  id,
  title,
  intro = "",
  link = "",
  body,
  cls = "",
}: Section): string => `<section class="section ${cls}" aria-labelledby="${id}">
  <div class="frame">
    <div class="section-h">
      <div><h2 class="h2" id="${id}">${title}</h2>${intro ? `<p class="section-intro">${intro}</p>` : ""}</div>
      ${link}
    </div>
    ${body}
  </div>
</section>`;

/** A "see all" link with an arrow. */
export const more = (href: string, label: string): string =>
  `<a class="more" href="${href}">${label} ${icon("arrow-right")}</a>`;

/** A button-styled link; `#contact` opens the contact form. */
export const btn = (href: string, label: string, kind = "", iconName = ""): string =>
  `<a class="btn${kind ? ` btn--${kind}` : ""}" href="${href}"${href === "#contact" ? " data-contact-open" : ""}>${label}${iconName ? ` ${icon(iconName)}` : ""}</a>`;

/** Fact list for a detail page sidebar, such as year, materials and time. */
export const facts = (rows: readonly (readonly [string, string | undefined | false])[]): string =>
  `<dl class="facts">${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("")}</dl>`;

/** Previous and next links at the foot of a detail page. */
export const pager = (
  ctx: PageContext,
  prev: readonly [string, string] | null,
  next: readonly [string, string] | null,
): string => `<nav class="pager frame" aria-label="More">
  ${prev ? `<a class="pager-link" href="${ctx.href(prev[1])}"><span class="pager-dir">${icon("arrow-left")} Previous</span><span class="pager-title">${esc(prev[0])}</span></a>` : "<span></span>"}
  ${next ? `<a class="pager-link pager-link--next" href="${ctx.href(next[1])}"><span class="pager-dir">Next ${icon("arrow-right")}</span><span class="pager-title">${esc(next[0])}</span></a>` : "<span></span>"}
</nav>`;
