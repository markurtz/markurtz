// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio: the list of works, one page per work, and one page per photo and film with its own
 * preview (N-143), ported from the mock's build (page-review/studio/final.md).
 *
 * @module
 */

import { smallCard, stLine, stPlace, video } from "../components/cards";
import { linkBtn, photoTimeline, type Moment } from "../components/gallery";
import { btn, facts, kickLine, more, pager, section } from "../components/page-header";
import { content, type Work } from "../content";
import { dims, esc, icon, plain, type FilmSource, type PageContext } from "../html";
import { listPage } from "./professional";
import {
  itemLinks,
  itemPath,
  studioItems,
  studioItemsOf,
  studioUp,
  workKick,
  type Page,
  type Which,
} from "./shared";

/** The Studio list. */
export const studioList = listPage({
  actions: (ctx) => btn(ctx.href("uses/#uses-camera-and-editing"), `${icon("camera")} See my kit`),
  title: "Studio",
  kicker: "Creator · Photographer · Filmmaker",
  current: "studio/",
  lede: "Photo and video from the places I've been lucky enough to reach, from the Antarctic Peninsula to Black Rock City.",
  list: (ctx) => ({
    noun: "places",
    view: "feature",
    pinLabel: "Favorites [confirm which three]",
    noCount: true,
    items: studioItems(ctx),
    filters: ["Polar", "Europe", "Americas", "Africa and Middle East"].map(
      (r) => ["region", r, r] as const,
    ),
  }),
  foot: (ctx) =>
    section({
      id: "kit-h",
      title: "What I shoot with",
      cls: "section--tint",
      link: more(ctx.href("uses/"), "See my kit"),
      body: `<p class="lede">[confirm: camera body] with [confirm: lenses].</p>`,
    }),
});

/**
 * A film player, or the placeholder image while the film has no file.
 *
 * @param f The film's MP4 and poster.
 * @param label The player's accessible name, already escaped.
 * @param sized Whether to reserve the film's 960×540 box.
 */
const filmTag = (f: FilmSource, label: string, sized = true): string => {
  const size = sized ? ' width="960" height="540"' : "";
  return f.src
    ? `<video controls playsinline preload="none" poster="${f.poster}" src="${f.src}"${size} aria-label="${label}"></video>`
    : `<img src="${f.poster}"${size} alt="${label}, coming soon" decoding="async">`;
};

/** The header line on a work page: place · month year · what's inside. */
const stMeta = (s: Work): string =>
  `${stPlace(s, false)} · [confirm month] ${s.shown ?? s.year} · ${s.yt ? "Film" : `${s.film ? "Film and " : ""}${s.photos.length} photos`}`;

/** Cinema band: the film large on a navy band, with the title and meta under it in light text. */
const filmBand = (ctx: PageContext, s: Work, film: { key: string }): string => {
  const f = ctx.film(film.key);
  const link = itemLinks(ctx, s)("film");
  return `<header class="cin">
    <div class="cin-in"><div class="cin-box">${filmTag(f, `${esc(s.title)} film`)}${linkBtn({ copy: link.page, embed: link.embed, local: link.local, label: `the ${s.title} film`, title: `${s.title} film` })}</div></div>
    <div class="cin-text">
      ${kickLine(workKick(s))}
      <h1 class="wk-title">${studioUp(ctx)}<span class="ph-here">${esc(s.title)}</span></h1>
      <p class="wk-meta">${icon("pin")}${esc(stMeta(s))}</p>
    </div>
  </header>`;
};

/** Short story paragraphs from Mark, shown after each day once written (none yet). */
const STORY: Record<string, readonly string[]> = {};

/**
 * A trip's photos as a timeline by day. Real dates come from each photo's capture time; until then
 * the days are stand-ins (two photos a day).
 */
const storyRows = (ctx: PageContext, s: Work, keys: readonly string[], offset: number): string => {
  const days: { key: string; n: number }[][] = [];
  keys.forEach((key, i) => {
    const item = { key, n: i + offset };
    if (i % 2) days[days.length - 1]?.push(item);
    else days.push([item]);
  });
  const moments: Moment[] = days.map((d, i) => ({
    id: `day-${i + 1}`,
    label: `⟦Day ${i + 1}⟧`,
    sub: `${d.length} ${d.length === 1 ? "photo" : "photos"}`,
    at: days.length > 1 ? i / (days.length - 1) : 0,
    items: d,
  }));
  return photoTimeline(ctx, {
    caption: s.title,
    moments,
    film: offset ? null : (s.film ?? null),
    story: STORY[s.slug] ?? [],
    alt: (n) => `${s.title}, photo ${n + 1} of ${s.photos.length}`,
    links: itemLinks(ctx, s),
  });
};

/** One work's page. */
export const studioWork =
  (s: Work) =>
  (ctx: PageContext): Page => {
    const more3 = content.studio
      .filter((o) => o !== s)
      .toSorted((a, b) => b.year - a.year)
      .slice(0, 3);
    const first = s.photos[0] as string;
    const [w, h] = dims(first);
    const link1 = itemLinks(ctx, s)(1);
    const top = s.film
      ? filmBand(ctx, s, s.film)
      : `<header class="media-hero">
    ${ctx.img(first, { alt: "", sizes: "100vw", priority: true })}${s.yt ? "" : linkBtn({ copy: link1.page, embed: link1.embed, local: link1.local, label: `photo 1 of ${s.title}`, cls: "tile-acts--hero", ratio: w / h, title: `${s.title}, photo 1` })}
    <div class="media-hero-text frame">
      ${kickLine(workKick(s))}
      <h1 class="h1">${studioUp(ctx)}<span class="ph-here">${esc(s.title)}</span></h1>
      <p class="media-hero-meta">${icon("pin")}${esc(stMeta(s))}</p>
    </div>
  </header>`;
    return {
      title: s.title,
      current: "studio/",
      description: `${s.title}: photos${s.film || s.yt ? " and a film" : ""} from ${s.place}.`,
      image: first,
      body: `<article class="trip">
  ${top}
  <div class="frame trip-intro">
    <div class="trip-text">
      <p class="lede">[confirm: N] days ${/Peninsula|coast/.test(s.place) ? "on" : "in"} ${esc(stPlace(s, false).replace(/^(⟦?)The /, "$1the "))}, [confirm: dates].</p>
      <p class="story">[confirm: a moment from the trip, in your words]</p>
    </div>
    ${facts([
      ["Where", esc(stPlace(s, false))],
      ["When", `[confirm month] ${s.shown ?? s.year}`],
      ["Camera", "[confirm]"],
      ["Lenses", "[confirm]"],
      ["Edited in", "[confirm]"],
    ])}
  </div>
  <div class="frame">${s.yt ? `<div class="detail-video">${video(ctx, s.yt, s.title, { sizes: "(min-width: 1000px) 1100px, 100vw" })}</div>` : s.film ? storyRows(ctx, s, s.photos, 0) : storyRows(ctx, s, s.photos.slice(1), 1)}</div>
  <p class="frame note-line">Photos${s.film ? " and the film" : ""} on this page are licensed CC BY-NC. For now each one shows a placeholder until it is uploaded.</p>
</article>
${section({
  id: "more-h",
  title: "More from Studio",
  cls: "section--tint",
  link: more(ctx.href("studio/"), "See all studio work"),
  body: `<ul class="view sc-grid" role="list">${more3.map((o) => `<li>${smallCard(ctx, { href: ctx.href(`studio/${o.slug}/`), eye: stLine(o), title: o.title })}</li>`).join("")}</ul>`,
})}`,
    };
  };

/** One photo's or film's own page: what a copied link opens, with its own preview. */
export const studioItem =
  (s: Work, which: Which) =>
  (ctx: PageContext): Page => {
    const list = studioItemsOf(s);
    const at = list.indexOf(which);
    const film = which === "film" ? s.film : undefined;
    const key = typeof which === "number" ? (s.photos[which - 1] as string) : undefined;
    const name = film ? "Film" : `Photo ${which} of ${s.photos.length}`;
    const alt = film ? `${s.title} film` : `${s.title}, photo ${which} of ${s.photos.length}`;
    const near = (d: number): [string, string] | null => {
      const other = list[at + d];
      return other === undefined
        ? null
        : [other === "film" ? "Film" : `Photo ${other}`, itemPath(s, other)];
    };
    const link = itemLinks(ctx, s)(which);
    let media = "";
    if (film) {
      const { src, poster } = ctx.film(film.key);
      media = `<div class="item-media item-media--film">${filmTag({ src, poster }, esc(alt))}${linkBtn({ copy: link.page, embed: link.embed, label: "this film", title: `${s.title} film` })}</div>`;
    } else if (key) {
      const [w, h] = dims(key);
      media = `<div class="item-media" data-gallery data-caption="${esc(s.title)}"><a href="${ctx.src(key)}" data-lightbox data-link="${link.page}">${ctx.img(key, { alt, sizes: "(min-width: 1100px) 1100px, 100vw", priority: true })}</a>${linkBtn({ copy: link.page, embed: link.embed, label: "this photo", ratio: w / h, title: alt })}</div>`;
    }
    return {
      title: `${s.title}, ${film ? "film" : `photo ${which}`}`,
      current: "studio/",
      description: `${film ? "A film" : `Photo ${which} of ${s.photos.length}`} from ${plain(s.title)}, ${plain(s.place)}. By Mark Kurtz.`,
      image: key ?? "",
      imageAlt: alt,
      film: film ?? null,
      body: `<article class="item-page">
  <div class="frame item-head">
    ${kickLine(workKick(s))}
    <h1 class="h2 item-title">${studioUp(ctx)}<a class="ph-up" href="${ctx.href(`studio/${s.slug}/`)}">${esc(s.title)}</a><span class="ph-sep" aria-hidden="true">/</span><span class="ph-here">${name}</span></h1>
    <p class="muted item-meta">${icon("pin")}${esc(stPlace(s, false))} · [confirm month] ${s.shown ?? s.year}</p>
  </div>
  <div class="frame"><figure class="item-fig">${media}<figcaption class="item-cap">${name} · <a href="${ctx.href(`studio/${s.slug}/`)}">See all of ${esc(s.title)}</a> · CC BY-NC</figcaption></figure></div>
</article>
${pager(ctx, near(-1), near(1))}`,
    };
  };

/** What an embed page shows: just the photo or film and a credit line linking back. */
export interface Embed {
  readonly title: string;
  readonly media: string;
  readonly href: string;
  readonly credit: string;
}

/** An embed: what the Embed button's iframe shows on someone else's page (N-144). */
export const studioEmbed =
  (s: Work, which: Which) =>
  (ctx: PageContext): Embed => {
    const film = which === "film" ? s.film : undefined;
    const key = typeof which === "number" ? (s.photos[which - 1] as string) : undefined;
    let media = "";
    if (film) {
      const { src, poster } = ctx.film(film.key);
      media = filmTag({ src, poster }, `${esc(plain(s.title))} film`, false);
    } else if (key)
      media = ctx.img(key, {
        alt: `${plain(s.title)}, photo ${which} of ${s.photos.length}`,
        sizes: "100vw",
        priority: true,
      });
    return {
      title: `${s.title}, ${film ? "film" : `photo ${which}`}`,
      media,
      href: itemLinks(ctx, s)(which).page,
      credit: `${plain(s.title)} · Mark Kurtz`,
    };
  };
