// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The cards for each kind of work, ported one to one from the mock's `components.mjs` (N-130).
 *
 * @module
 */

import type { Paper, Post, Project, Repo, Talk, Work } from "../content";
import { esc, icon, longDate, month, plain, slug, t, type PageContext } from "../html";
import { ext } from "./shell";

const LANG: Record<string, string> = { Python: "python", Rust: "rust" };

/** GitHub-style repository card. */
export const repoCard = (
  r: Repo,
  withId = true,
): string => `<article class="card repo"${withId ? ` id="${r.id}"` : ""}>
  <div class="repo-top">
    <span class="repo-icon">${icon("book")}</span>
    <h3 class="repo-name"><a class="stretch" href="https://github.com/${r.owner}/${r.name}" rel="noopener"><span class="repo-owner">${r.owner}/</span>${r.name}</a></h3>
    <span class="badge">${r.role}</span>
  </div>
  <p class="repo-desc">${esc(r.desc)}</p>
  <p class="repo-foot"><span class="lang"><i class="dot dot--${LANG[r.lang] ?? slug(r.lang)}"></i>${r.lang}</span><span class="status status--${slug(r.status)}">${r.status}</span><span>Since ${r.year}</span><span class="repo-gh">${icon("github")}</span></p>
</article>`;

/** One paper or patent: kind, venue and citations, a Cite button on papers, then the title and authors. */
export const researchEntry = (p: Paper, withId = true): string => {
  const link = p.links[0]?.url;
  const cite = `${plain(p.authors)}. ${plain(p.title)}. ${p.venue}, ${p.year}.`.replace(
    /\s?\[confirm[^\]]*\]/g,
    "",
  );
  return `<article class="card rc"${withId ? ` id="${p.id}"` : ""}>
  <p class="rc-top"><span class="badge badge--${slug(p.kind)}">${p.kind}</span><span class="rc-venue">${esc(p.venue)}</span>${p.cites ? `<span class="rc-cites">${p.cites} citations</span>` : ""}${
    p.kind === "Paper"
      ? `<button class="chip rc-cite" type="button" data-copy="${esc(cite)}" aria-label="Cite: copy the citation for ${esc(plain(p.title))}">${icon("copy")}Cite</button>`
      : ""
  }</p>
  <h3 class="paper-title">${link ? `<a href="${link}" rel="noopener">${esc(p.title)}</a>` : esc(p.title)}</h3>
  <p class="paper-authors">${t(p.authors)}</p>
</article>`;
};

/** A video that loads YouTube only when pressed; the thumbnail is the real one. */
export const video = (
  ctx: PageContext,
  id: string,
  title: string,
  { sizes = "(min-width: 1000px) 33vw, 100vw", priority = false } = {},
): string =>
  `<button class="video" type="button" data-yt="${id}" data-title="${esc(title)}" aria-label="Play video: ${esc(title)}">${ctx.img(`yt-${id}`, { sizes, priority })}<span class="play">${icon("play")}</span></button>`;

/** The words for a talk's tier. */
export const TIER: Record<number, string> = { 1: "Keynote", 2: "Talk", 3: "Webinar" };

/** Capitalizes the first letter. */
export const cap = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** A talk card with its real thumbnail. */
export const talkCard = (ctx: PageContext, k: Talk, withId = true): string => {
  const kind = k.tags[0] ?? "talk";
  return `<article class="talk"${withId ? ` id="${k.id}"` : ""}>
  ${video(ctx, k.yt, k.title, { sizes: k.tier === 1 ? "(min-width: 1000px) 50vw, 100vw" : "(min-width: 1000px) 33vw, 100vw" })}
  <div class="talk-body">
    <p class="eyebrow">${kind === "talk" ? TIER[k.tier] : cap(kind)} · ${k.year}</p>
    <h3 class="talk-title">${esc(k.title)}</h3>
    <p class="muted">${esc(k.venue)}</p>
  </div>
</article>`;
};

const CARD_SIZES = "(min-width: 1000px) 33vw, (min-width: 640px) 50vw, 100vw";

/** What a compact card shows. */
export interface CompactCard {
  readonly href: string;
  readonly eye: string;
  readonly title: string;
  readonly thumb?: string;
  readonly iconName?: string;
  readonly external?: boolean;
}

/** A compact card for the highlights at the top of a list: a thumbnail or an icon tile, then eyebrow and title. */
export const compactCard = (
  ctx: PageContext,
  { href, eye, title, thumb = "", iconName = "file", external = false }: CompactCard,
): string => `<article class="card cp">
  <span class="cp-media${thumb ? "" : " cp-media--icon"}">${thumb ? ctx.img(thumb, { sizes: "64px" }) : icon(iconName)}</span>
  <div class="cp-body"><p class="eyebrow">${esc(eye)}</p><h3 class="cp-title"><a class="stretch" href="${href}"${external ? ' rel="noopener"' : ""}>${esc(title)}</a>${external ? ext : ""}</h3></div>
</article>`;

/** What a photo card shows. */
export interface PhotoCard {
  readonly id?: string;
  readonly href: string;
  readonly eye: string;
  readonly title: string;
  readonly desc?: string;
  readonly photos?: readonly string[];
  readonly film?: { readonly key: string; readonly dur: string } | null;
  readonly count?: string;
  readonly badge?: string;
  readonly over?: boolean;
  readonly art?: string;
  readonly priority?: boolean;
  readonly hover?: boolean;
}

/**
 * A photo card: framed (photo, then a panel with eyebrow, title and one line) or, with `over`, the
 * title on the photo. Three or more photos make a mosaic; a film leads it.
 */
export const photoCard = (
  ctx: PageContext,
  {
    id = "",
    href,
    eye,
    title,
    desc = "",
    photos = [],
    film = null,
    count = "",
    badge = "",
    over = false,
    art = "",
    priority = false,
    hover = true,
  }: PhotoCard,
): string => {
  const overlay = over
    ? `<div class="gc-over"><p class="gc-eye">${esc(eye)}</p><h3 class="gc-title"><a class="stretch" href="${href}">${esc(title)}</a></h3></div>`
    : "";
  const pic = (k: string | undefined, sizes = CARD_SIZES): string =>
    k ? ctx.img(k, { sizes, priority }) : "";
  let lead = "";
  if (film) {
    const { src, poster } = ctx.film(film.key);
    const play = hover && src !== null;
    lead = `<span class="vlead"${play ? " data-hoverplay" : ""}><img src="${poster}" width="960" height="540" alt="" loading="lazy" decoding="async">${
      play
        ? `<video class="vm-clip" muted loop playsinline preload="none" data-src="${src}" aria-hidden="true"></video>`
        : ""
    }<span class="vm-hover"><span class="vh">Film, </span>${icon("play")}⟦${film.dur}⟧</span></span>`;
  }
  const tiles = film ? photos.slice(0, 2) : photos.slice(0, 3);
  const shown = (film ? 1 : 0) + tiles.length;
  const rest = (film ? 1 : 0) + photos.length - shown;
  const small = "(min-width: 1000px) 12vw, 25vw";
  let main: string;
  if (art) main = `<div class="gc-main">${art}${overlay}</div>`;
  else if (shown >= 3) {
    const [a, b, d] = film ? [undefined, ...tiles] : tiles;
    main = `<div class="gc-main gc-mos">${film ? lead : pic(a)}${pic(b, small)}<span class="gc-last">${pic(d, small)}${rest > 0 ? `<b>+${rest}</b>` : ""}</span>${overlay}</div>`;
  } else main = `<div class="gc-main">${film ? lead : pic(photos[0])}${overlay}</div>`;
  const tag = shown < 3 && count ? `<span class="shot-count">${count}</span>` : "";
  return `<article class="card gc${over ? " gc--over" : ""}${film ? " gc--video" : ""}"${id ? ` id="${id}"` : ""}>
  <div class="gc-media">${main}${tag}${badge ? `<span class="tile-badge">${badge}</span>` : ""}</div>
  <div class="gc-body"${over ? " hidden" : ""}><p class="eyebrow">${esc(eye)}</p><h3 class="tile-title"><a class="stretch" href="${href}">${esc(title)}</a></h3>${desc ? `<p class="tile-desc">${esc(desc)}</p>` : ""}</div>
</article>`;
};

/** A workshop section's display name. */
export const SUBNAME: Record<string, string> = {
  builds: "Builds",
  designs: "Designs",
  code: "Code",
};

/** A workshop project's field, marked as a guess where `tbd` holds it for launch. */
export const wf = (
  w: Project,
  key: "title" | "year" | "desc" | "files",
  value: string | number | undefined = w[key],
): string => {
  if (value === undefined || value === "") return "";
  return (w.tbd ?? []).includes(key) ? `⟦${value}⟧` : String(value);
};

/** The first sentence of a description. */
const firstLine = (text: string): string => `${(text.split(". ")[0] ?? text).replace(/\.$/, "")}.`;

/** A pattern that stands in for a project that has no photo yet (MAV Grid). */
const gridArt = `<div class="grid-art" role="img" aria-label="A grid of storage modules">${"<span></span>".repeat(12)}</div>`;

/** Workshop project: a framed photo card. */
export const projectCard = (ctx: PageContext, w: Project, withId = true): string =>
  photoCard(ctx, {
    id: withId ? w.slug : "",
    href: ctx.href(`workshop/${w.sub}/${w.slug}/`),
    eye: `${SUBNAME[w.sub]} · ${wf(w, "year")}`,
    title: wf(w, "title"),
    desc: wf(w, "desc", firstLine(w.desc)),
    photos: w.img ? [w.img] : [],
    art: w.img ? "" : gridArt,
    badge: w.badge ?? "",
  });

const MORE: Record<string, string> = {
  builds: "Read the build",
  designs: "See the design",
  code: "See the project",
};

/** Featured work: the short split, a full row with the photo at 5/12 width. */
export const featuredCard = (ctx: PageContext, w: Project, withId = true): string => {
  const material = w.materials
    ? /⟦/.test(w.materials)
      ? `⟦${w.materials.replace(/[⟦⟧]/g, "").split(",")[0]}⟧`
      : w.materials.split(",")[0]
    : "";
  const factList = [material, w.time, w.files].filter((f): f is string => Boolean(f));
  return `<article class="card ft2 ft2--split"${withId ? ` id="${w.slug}"` : ""}>
  <div class="ft2-media">${w.img ? ctx.img(w.img, { sizes: "(min-width: 820px) 480px, 100vw" }) : gridArt}</div>
  <div class="ft2-body">
    <p class="eyebrow">${SUBNAME[w.sub]} · ${w.year} · Featured</p>
    <h3 class="ft2-title"><a class="stretch" href="${ctx.href(`workshop/${w.sub}/${w.slug}/`)}">${esc(w.title)}</a></h3>
    <p class="ft2-desc ft2-clamp">${esc(w.desc)}</p>
    <p class="ft2-facts">${factList.map((f) => `<span>${esc(f)}</span>`).join("")}</p>
    <span class="more" aria-hidden="true">${MORE[w.sub]} ${icon("arrow-right")}</span>
  </div>
</article>`;
};

/** A Studio work's place: the short area where there is one, marked as a guess where it was guessed. */
export const stPlace = (s: Work, short = true): string => {
  const p = (short && s.area) || s.place;
  return s.guessed ? `⟦${p}⟧` : p;
};

/** The line over a Studio title: place and month (months are held for launch). */
export const stLine = (s: Work): string => `${stPlace(s)} · [confirm month] ${s.shown ?? s.year}`;

/** Studio work: title on the photo, a mosaic for sets, and a film that plays on hover. */
export const studioCard = (
  ctx: PageContext,
  s: Work,
  withId = true,
  { priority = false, hover = true } = {},
): string =>
  photoCard(ctx, {
    id: withId ? s.slug : "",
    href: ctx.href(`studio/${s.slug}/`),
    eye: stLine(s),
    hover,
    title: s.title,
    photos: s.photos,
    film: s.film ?? null,
    count: s.yt ? "Video" : `${s.photos.length} photos`,
    over: true,
    priority,
  });

/** A section's display name. */
export const SECTION: Record<string, string> = {
  professional: "Professional",
  workshop: "Workshop",
  studio: "Studio",
};

/** Where a post lives: its page here, or the original elsewhere. */
export const postUrl = (ctx: PageContext, p: Post): string =>
  p.hosted ? ctx.href(`blog/${p.slug}/`) : (p.url ?? "");

/** One post in a list: date, title, where it lives. */
export const postRow = (ctx: PageContext, p: Post): string => `<article class="post-row">
  <time class="post-date" datetime="${p.date}">${month(p.date)}</time>
  <div class="post-main">
    <h3 class="post-title"><a class="stretch" href="${postUrl(ctx, p)}"${p.hosted ? "" : ' rel="noopener"'}>${esc(p.title)}</a></h3>
    <p class="post-meta">${SECTION[p.section]} · ${cap(p.sub)}</p>
  </div>
  <span class="post-source">${p.hosted ? "On this site" : `${esc(p.source)} ${icon("arrow-up-right")}`}</span>
</article>`;

const readTime = (p: Post): string => (p.hosted ? `${p.read ?? 4} min read` : "");

/** A post as a full-width card, built like the paper cards. Hosted posts show their cover on the right. */
export const postEntry = (
  ctx: PageContext,
  p: Post,
): string => `<article class="card rc bc${p.img ? " bc--img" : ""}">
  <div class="bc-main">
    <p class="rc-top"><span class="badge${p.hosted ? " badge--paper" : ""}">${p.hosted ? "On this site" : esc(p.source)}</span><span class="rc-venue">${SECTION[p.section]} · ${cap(p.sub)}</span><time class="rc-cites" datetime="${p.date}">${longDate(p.date)}</time>${p.hosted ? `<span class="rc-cites">${readTime(p)}</span>` : ""}</p>
    <h3 class="paper-title"><a class="stretch" href="${postUrl(ctx, p)}"${p.hosted ? "" : ' rel="noopener"'}>${esc(p.title)}</a></h3>
    ${p.excerpt || !p.hosted ? `<p class="bc-excerpt">${esc(p.excerpt ?? "[confirm: one-line summary]")}</p>` : ""}
    <p class="bc-go">${p.hosted ? `Read the post ${icon("arrow-right")}` : `Read on ${esc(p.source)} ${icon("arrow-up-right")}`}</p>
  </div>
  ${p.img ? `<div class="bc-thumb">${ctx.img(p.img, { sizes: "(min-width: 820px) 240px, 100vw" })}</div>` : ""}
</article>`;

/** The small card: no image, a one-line eyebrow and a two-line title (pinned bands, related strips). */
export const smallCard = (
  _ctx: PageContext,
  { href, eye, title }: { href: string; eye: string; title: string },
): string =>
  `<article class="card sc"><p class="eyebrow">${esc(eye)}</p><h3 class="sc-t"><a class="stretch" href="${href}">${esc(title)}</a></h3></article>`;
