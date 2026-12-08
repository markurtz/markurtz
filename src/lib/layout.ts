// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The document around every page, ported from the mock's `layout()`: the head (title, canonical,
 * link previews, icons, feeds, the Content Security Policy and the theme script) and the body's
 * shell. `Base.astro` places these strings and lets Astro add the bundled stylesheet and script.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { contactDialog, footer, header, personLd, banner } from "./components/shell";
import { API_URL, MEDIA_BASE, TURNSTILE_SITE_KEY, absolute } from "./config";
import { content } from "./content";
import { esc, plain, type PageContext } from "./html";
import type { Page } from "./pages/shared";
import { unmark } from "./held";
import { artSubjects, finish } from "./render";

/**
 * Applies the saved theme before first paint, so a dark-theme visitor never sees a light flash.
 * "system" (the default) sets nothing and lets prefers-color-scheme decide.
 */
export const THEME_SCRIPT =
  '(()=>{try{const t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch{}})();';

/** The CSP source for one inline script. */
export const scriptHash = (script: string): string =>
  `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

/** The origin of an absolute address, or nothing for a relative one. */
const originOf = (url: string): string[] => (/^https?:\/\//.test(url) ? [new URL(url).origin] : []);

/** Where Turnstile's script and frame come from. */
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/**
 * The Content Security Policy every page carries in a meta element (N-153). Pages on GitHub Pages
 * cannot send headers, so frame-ancestors and reporting wait for the domain (config/headers.ts).
 */
export const csp = (): string => {
  const media = originOf(MEDIA_BASE);
  const api = originOf(API_URL);
  const turnstile = TURNSTILE_SITE_KEY ? [TURNSTILE_ORIGIN] : [];
  const policy: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", scriptHash(THEME_SCRIPT), ...turnstile]],
    // Inline style attributes carry layout numbers such as a photo's aspect ratio.
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "https://i.ytimg.com", ...media]],
    ["media-src", ["'self'", ...media]],
    ["font-src", ["'self'"]],
    ["frame-src", ["https://www.youtube-nocookie.com", ...turnstile]],
    ["connect-src", ["'self'", ...api, ...turnstile]],
    ["form-action", ["'self'", ...api]],
    ["base-uri", ["'self'"]],
    ["object-src", ["'none'"]],
  ];
  return policy.map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
};

/** The absolute address of a photo or film file, for link previews. */
export const mediaUrl = (file: string): string =>
  MEDIA_BASE ? `${MEDIA_BASE}${file}` : absolute(`media/${file}`);

/** The link-preview image for a page: its photo or film poster cropped to 1200×630, else the section banner. */
export const ogImageKey = (page: Page): string =>
  page.film ? `${page.film.key}-poster` : (page.image ?? "");

/**
 * The head's contents for one page.
 *
 * @param ctx The page's link helpers.
 * @param page What the page function returned.
 * @param finished The finished body, to find the art it shows.
 * @param base For the 404 page: a base address, so its relative links work at any depth.
 */
export const head = (ctx: PageContext, page: Page, finished: string, base = ""): string => {
  const { name, description: siteDescription } = content.site;
  const description = page.description ?? siteDescription;
  const title = page.home ? name : `${plain(page.title)} · ${name}`;
  const shortTitle = page.home ? name : plain(page.title);
  const url = absolute(ctx.path);
  const ogKey = ogImageKey(page);
  const ogImg = ogKey
    ? absolute(`media/og/${ogKey}.jpg`)
    : absolute(`media/art/png/banners/${banner(ctx.path)}.png`);
  const subjects = artSubjects(finished);
  const art = (file: string): string =>
    `<script src="${ctx.asset(`assets/art/${file}`)}" defer></script>`;
  // Held marks never show in the head: previews and search results get the plain words.
  return unmark(
    [
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `<meta http-equiv="Content-Security-Policy" content="${csp()}">`,
      '<meta name="referrer" content="strict-origin-when-cross-origin">',
      base ? `<base href="${base}">` : "",
      '<meta name="color-scheme" content="light dark">',
      '<meta name="theme-color" content="#F8FAFC" media="(prefers-color-scheme: light)">',
      '<meta name="theme-color" content="#0B1220" media="(prefers-color-scheme: dark)">',
      `<title>${esc(title)}</title>`,
      `<meta name="description" content="${esc(description)}">`,
      page.noindex
        ? '<meta name="robots" content="noindex">'
        : `<link rel="canonical" href="${url}">`,
      `<meta property="og:type" content="${page.home ? "website" : "article"}">`,
      `<meta property="og:title" content="${esc(shortTitle)}">`,
      `<meta property="og:description" content="${esc(description)}">`,
      `<meta property="og:url" content="${url}">`,
      `<meta property="og:site_name" content="${esc(name)}">`,
      `<meta property="og:image" content="${ogImg}">`,
      `<meta property="og:image:type" content="${ogKey ? "image/jpeg" : "image/png"}">`,
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      ogKey
        ? `<meta property="og:image:alt" content="${esc(page.imageAlt ?? plain(page.title))}">`
        : "",
      ...(page.film
        ? [
            `<meta property="og:video" content="${mediaUrl(`${page.film.key}.mp4`)}">`,
            '<meta property="og:video:type" content="video/mp4">',
            '<meta property="og:video:width" content="960">',
            '<meta property="og:video:height" content="540">',
          ]
        : []),
      '<meta name="twitter:card" content="summary_large_image">',
      `<meta name="twitter:title" content="${esc(shortTitle)}">`,
      `<meta name="twitter:description" content="${esc(description)}">`,
      `<meta name="twitter:image" content="${ogImg}">`,
      `<link rel="icon" href="${ctx.asset("media/art/mark/favicon.ico")}" sizes="16x16 32x32 48x48">`,
      `<link rel="icon" href="${ctx.asset("media/art/mark/favicon.svg")}" type="image/svg+xml">`,
      `<link rel="apple-touch-icon" href="${ctx.asset("media/art/png/mark/apple-touch-icon.png")}">`,
      `<link rel="manifest" href="${ctx.asset("media/art/mark/site.webmanifest")}">`,
      `<link rel="alternate" type="application/rss+xml" title="${esc(name)}: Blog" href="${ctx.href("blog/feed.xml")}">`,
      `<link rel="alternate" type="application/atom+xml" title="${esc(name)}: Blog (Atom)" href="${ctx.href("blog/atom.xml")}">`,
      `<link rel="alternate" type="application/feed+json" title="${esc(name)}: Blog (JSON)" href="${ctx.href("blog/feed.json")}">`,
      ...(page.oembed && API_URL
        ? [
            `<link rel="alternate" type="application/json+oembed" href="${API_URL}/oembed?url=${encodeURIComponent(url)}" title="${esc(shortTitle)}">`,
          ]
        : []),
      `<script>${THEME_SCRIPT}</script>`,
      ...(subjects.length
        ? [
            art("field2.js"),
            ...subjects.map((k) => art(`subj/${k}.js`)),
            art("art-motion.js"),
            art("page-art.js"),
          ]
        : []),
      page.home
        ? `<script type="application/ld+json">${JSON.stringify(personLd()).replace(/</g, "\\u003c")}</script>`
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
};

/** The body's contents: skip link, header, main, footer and the contact dialog, finished. */
export const body = (ctx: PageContext, page: Page): string =>
  finish(`<a class="skip-link" href="#main">Skip to content</a>
${header(ctx, page.current ?? "")}
<main id="main">
${page.body}
</main>
${footer(ctx)}
${contactDialog(ctx)}`);

/** One whole page: the head's and the body's contents. */
export const renderPage = (
  ctx: PageContext,
  page: Page,
  base = "",
): { head: string; body: string } => {
  const finished = body(ctx, page);
  return { head: head(ctx, page, finished, base), body: finished };
};
