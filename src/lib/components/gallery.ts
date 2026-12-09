// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Photos: justified rows, the timeline of moments, and the three buttons every Studio photo and
 * film carries (Copy link, Embed and More), ported from the mock's `components.mjs` (N-143).
 *
 * @module
 */

import { dims, esc, icon, plain, type PageContext } from "../html";
import { jumpBar } from "./list";

const DOTS = `<svg class="icon" viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>`;

/** What the share buttons copy. */
export interface LinkButtons {
  /** The item's public page, absolute. */
  readonly copy: string;
  /** The item's embed page, absolute. */
  readonly embed: string;
  /** Words for screen readers, such as "photo 3". */
  readonly label: string;
  /** Extra classes. */
  readonly cls?: string;
  /** Width over height, for the embed's frame. */
  readonly ratio?: number;
  /** The item's title, for the embed and the credit line. */
  readonly title?: string;
  /** The item's page as a link relative to this page, for "Open its page". */
  readonly local?: string;
}

/**
 * The three round glass buttons at the top right of every Studio photo and film: Copy link copies
 * its public page, Embed copies an iframe of its embed page, and More holds Share…, Open its page
 * and Copy credit line.
 */
export const linkBtn = ({
  copy,
  embed,
  label,
  cls = "",
  ratio = 16 / 9,
  title = "",
  local = "",
}: LinkButtons): string => {
  const h = Math.round(960 / ratio);
  const frame = `<iframe src="${embed}" width="960" height="${h}" style="border:0;width:100%;height:auto;aspect-ratio:960/${h}" title="${plain(title || label)} by Mark Kurtz" loading="lazy" allowfullscreen></iframe>`;
  const credit = `${plain(title || label)}. ${/\bfilm\b/.test(label) ? "Film" : "Photo"} by Mark Kurtz, CC BY-NC 4.0. ${copy}`;
  return `<span class="tile-acts${cls ? ` ${cls}` : ""}"><button class="tile-link" type="button" data-copy="${esc(copy)}" aria-label="Copy link to ${esc(label)}">${icon("link")}<span class="tl-say" data-say>Copy link</span></button><button class="tile-link" type="button" data-copy="${esc(frame)}" aria-label="Copy embed code for ${esc(label)}">${icon("code")}<span class="tl-say" data-say>Embed</span></button><button class="tile-link" type="button" data-more aria-haspopup="menu" aria-expanded="false" data-page="${esc(copy)}"${local ? ` data-local="${local}"` : ""} data-credit="${esc(credit)}" aria-label="More ways to share ${esc(label)}">${DOTS}<span class="tl-say" data-say>More</span></button></span>`;
};

/** One photo in a gallery: its key and its 0-based number in the work. */
export interface GalleryItem {
  readonly key: string;
  readonly n: number;
}

/** The public page and embed page of item `which` (a 1-based photo number or "film"). */
export type ItemLinks = (which: number | "film") => { page: string; embed: string; local: string };

/** What a gallery shows. */
export interface GalleryOptions {
  readonly items: readonly GalleryItem[];
  readonly nested?: boolean;
  readonly alt?: (n: number) => string;
  readonly film?: { readonly key: string } | null;
  readonly links?: ItemLinks;
}

/** The film attributes a gallery carries, so the viewer can put the film first. */
const filmAttrs = (
  ctx: PageContext,
  film: { readonly key: string } | null | undefined,
  links: ItemLinks | undefined,
): string => {
  if (!film) return "";
  const f = ctx.film(film.key);
  if (!f.src) return "";
  return ` data-film="${f.src}" data-film-poster="${f.poster}"${links ? ` data-film-link="${links("film").page}"` : ""}`;
};

/**
 * Photos in justified rows: each photo grows by its aspect ratio, so rows end flush. Each opens the
 * photo viewer; a work's film joins the viewer's set first.
 */
export const gallery = (
  ctx: PageContext,
  caption: string,
  {
    items,
    nested = false,
    alt = (n) => `${caption}, photo ${n + 1}`,
    film = null,
    links,
  }: GalleryOptions,
): string =>
  `<ul class="gallery" role="list"${nested ? "" : ` data-gallery data-caption="${esc(caption)}"${filmAttrs(ctx, film, links)}`}>${items
    .map(({ key, n }) => {
      const [w, h] = dims(key);
      const link = links?.(n + 1);
      return `<li style="--r:${(w / h).toFixed(3)}"><a href="${ctx.src(key)}" data-lightbox data-caption="${esc(caption)}"${link ? ` data-link="${link.page}"` : ""}>${ctx.img(key, { alt: alt(n), sizes: "(min-width: 1000px) 50vw, 100vw" })}</a>${
        link
          ? linkBtn({
              copy: link.page,
              embed: link.embed,
              local: link.local,
              label: `photo ${n + 1}`,
              ratio: w / h,
              title: alt(n),
            })
          : ""
      }</li>`;
    })
    .join("")}</ul>`;

/** One moment on a photo timeline. */
export interface Moment {
  readonly id: string;
  readonly label: string;
  readonly sub?: string;
  readonly at: number;
  readonly items: readonly GalleryItem[];
}

/**
 * Photos as a timeline of moments, like the list pages' year rail. A line on top jumps to each
 * moment. The whole timeline is one viewer set (film first, if any).
 */
export const photoTimeline = (
  ctx: PageContext,
  {
    caption,
    moments,
    film = null,
    links,
    story = [],
    alt = (n: number) => `${caption}, photo ${n + 1}`,
  }: {
    caption: string;
    moments: readonly Moment[];
    film?: { readonly key: string } | null;
    links?: ItemLinks;
    story?: readonly string[];
    alt?: (n: number) => string;
  },
): string => {
  const jump = jumpBar(
    moments.map((m) => ({ id: m.id, label: m.label, at: m.at, n: m.items.length })),
    `Jump to a ${caption} moment`,
  );
  return `<div class="ptl" data-gallery data-timeline data-caption="${esc(caption)}"${filmAttrs(ctx, film, links)}>${jump ? `<div class="tl-row tl-row--solo">${jump}</div>` : ""}${moments
    .map(
      (m, i) => `<section class="rail ptl-m" id="${m.id}" data-moment aria-label="${esc(m.label)}">
    <h2 class="rail-y ptl-y">${m.label}${m.sub ? `<small>${m.sub}</small>` : ""}</h2>
    <div>${gallery(ctx, caption, { items: m.items, nested: true, ...(links ? { links } : {}), alt })}${story[i] ? `<p class="lede story">${esc(story[i])}</p>` : ""}</div>
  </section>`,
    )
    .join("")}</div>`;
};
