// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the head of every page needs beyond its route's row: the theme script and its hash, the
 * Content Security Policy, preview images and the Person data on Home. `Base.astro` writes the head.
 *
 * @module
 */

import { createHash } from "node:crypto";
import {
  ANALYTICS_REPORT,
  ANALYTICS_SCRIPT,
  ANALYTICS_TOKEN,
  MEDIA_BASE,
  absolute,
} from "./config";
import { FILM_COPIES } from "@markurtz/media-contract/files";
import { palette } from "@markurtz/tokens";
import type { PageMeta } from "./routes";
import { isPrivate, isQuiet } from "./private-paths";
import { ytThumb } from "./youtube";
import { siteConfig } from "../site.config";

/**
 * Applies the saved theme before first paint, so a dark-theme visitor never sees a light flash.
 * "system" (the default) sets nothing and lets prefers-color-scheme decide. It also marks a visitor
 * who allows motion (`data-art="live"`), so a page top that will draw itself starts blank, and a
 * browser with saved client galleries, so Studio holds their space from the start and nothing below
 * moves.
 */
export const THEME_SCRIPT =
  '(()=>{const d=document.documentElement;try{const t=localStorage.getItem("theme");if(t==="light"||t==="dark")d.dataset.theme=t;const g=JSON.parse(localStorage.getItem("clients.galleries")||"[]");if(Array.isArray(g)&&g.length)d.dataset.galleries=String(Math.min(g.length,3))}catch{}if(!matchMedia("(prefers-reduced-motion: reduce)").matches)d.dataset.art="live"})();';

/** The CSP source for one inline script. */
export const scriptHash = (script: string): string =>
  `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

/** The origin of an absolute address, or nothing for a relative one. */
export const originOf = (url: string): string[] =>
  /^https?:\/\//.test(url) ? [new URL(url).origin] : [];

/** Where YouTube's thumbnails come from (src/lib/youtube.ts), for the image sources of a CSP. */
export const YT_THUMBS = "https://i.ytimg.com";

/**
 * Which rule a page gets: public pages run the site search, which needs WebAssembly; quiet pages
 * run it too but count no visits and send no referrer; the client portal and shared links have no
 * search and keep the strict rule.
 */
export type CspKind = "public" | "quiet" | "private";

export { PRIVATE_PATHS, QUIET_PATHS } from "./private-paths";

/** The rule for a page's path under the site's root (`studio/clients/`, `studio/`). */
export const cspKindOf = (path: string): CspKind =>
  isPrivate(path) ? "private" : isQuiet(path) ? "quiet" : "public";

/**
 * Whether a page counts its visits with Cloudflare's beacon: public pages in the production build
 * only. A private page's address can hold a live link (`/s/<token>`), and the beacon sends its
 * page's address away, so the client portal, shared links and the page a dead link opens never
 * load it.
 */
export const counted = (kind: CspKind): boolean => Boolean(ANALYTICS_TOKEN) && kind === "public";

/**
 * The Content Security Policy every page carries in a meta element and in `_headers`. Public
 * pages add only 'wasm-unsafe-eval', which lets the search run WebAssembly but never script
 * made from text, and the beacon's origins where it runs.
 */
export const csp = (kind: CspKind = "public"): string => {
  const media = originOf(MEDIA_BASE);
  // Page counts: Cloudflare's beacon, on public pages of the production build only.
  const beacon = counted(kind) ? [new URL(ANALYTICS_SCRIPT).origin] : [];
  const report = counted(kind) ? [ANALYTICS_REPORT] : [];
  const policy: [string, string[]][] = [
    ["default-src", ["'self'"]],
    [
      "script-src",
      [
        "'self'",
        ...(kind === "private" ? [] : ["'wasm-unsafe-eval'"]),
        scriptHash(THEME_SCRIPT),
        ...beacon,
      ],
    ],
    // No inline styles: a photo's aspect ratio is a class.
    ["style-src", ["'self'"]],
    // A private page embeds no film from YouTube, so it allows neither its frames nor its thumbnails.
    ["img-src", ["'self'", "data:", ...(kind === "private" ? [] : [YT_THUMBS]), ...media]],
    ["media-src", ["'self'", ...media]],
    ["font-src", ["'self'"]],
    ["frame-src", kind === "private" ? ["'none'"] : ["https://www.youtube-nocookie.com"]],
    ["connect-src", ["'self'", ...report]],
    ["form-action", ["'self'"]],
    ["base-uri", ["'self'"]],
    ["object-src", ["'none'"]],
  ];
  return policy.map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
};

/**
 * The embed pages' stylesheet (`embed/style.css`, for `embed/studio/albums/<album>/<which>/`):
 * standalone pages with no site CSS, so its colors come from the tokens module, not tokens.css.
 * A file of the site's own, not a style element, so the public policy allows it too.
 */
export const EMBED_STYLE = (() => {
  const { "navy-950": page, "slate-100": ink, white, "teal-600": hover } = palette;
  return `html,body{margin:0;height:100%;background:${page};color:${ink};font:500 13px/1.3 system-ui,sans-serif}
main{position:fixed;inset:0;overflow:hidden}
main img,main video{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:contain}
main .pic-blur{object-fit:cover;filter:blur(12px);transform:scale(1.1)}
.cr{position:absolute;left:8px;bottom:8px;display:inline-flex;gap:6px;align-items:center;max-width:calc(100% - 16px);padding:6px 10px;border-radius:999px;background:color-mix(in srgb, ${page} 60%, transparent);color:${white};text-decoration:none;backdrop-filter:blur(6px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cr:hover{background:${hover}}
.cr:focus-visible{outline:2px solid ${white};outline-offset:2px}`;
})();

/**
 * The embed pages' policy: no scripts, their stylesheet from this site, and pictures and films
 * only from this site, the media host and YouTube's thumbnails.
 */
export const embedCsp = (): string => {
  const media = originOf(MEDIA_BASE);
  return [
    "default-src 'none'",
    ["img-src 'self' data:", YT_THUMBS, ...media].join(" "),
    ["media-src 'self'", ...media].join(" "),
    "style-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
};

/**
 * The policy `_headers` sends a page: its meta element's, and who may show it in a frame, which
 * only a header can say. Embeds go in anyone's page; no other page goes in any frame, so none can
 * be laid under a lure on someone else's site. Under `embed/` the header sends the public policy:
 * an embed's own meta policy narrows it, and an address there with no embed gets the site's 404
 * page, which needs the public one.
 */
export const sentCsp = (kind: CspKind | "embed"): string =>
  kind === "embed" ? `${csp("public")}; frame-ancestors *` : `${csp(kind)}; frame-ancestors 'none'`;

/** The link-preview image for a page: its photo or film poster cropped to 1200×630, else the section banner. */
export const ogImageKey = (page: Pick<PageMeta, "image" | "film">): string =>
  // A YouTube thumbnail is not Mark's to crop into a preview: those pages show their banner.
  page.film ? `${page.film.key}-poster` : page.image && !ytThumb(page.image) ? page.image : "";

/**
 * The size a link preview states for a film: the copy it plays, whose short side is 1080 pixels, in
 * the film's own shape. Nothing for a film whose size isn't known.
 */
export const previewFilmSize = (
  film: { readonly width: number; readonly height: number } | undefined,
): { readonly width: number; readonly height: number } | null => {
  if (!film || !(film.width > 0) || !(film.height > 0)) return null;
  const scale = FILM_COPIES[0] / Math.min(film.width, film.height);
  return { width: Math.round(film.width * scale), height: Math.round(film.height * scale) };
};

/** The schema.org Person on the home page. */
export const personLd = (): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "Person",
  name: siteConfig.name,
  url: absolute(),
  jobTitle: siteConfig.job.title,
  worksFor: { "@type": "Organization", name: siteConfig.job.org },
  sameAs: siteConfig.profiles.map((p) => p.url),
});

/** The share banner for a page: PNG, because link previews don't read SVG. */
export const banner = (path: string): string =>
  ["professional", "lab", "studio", "blog"].find((s) => path.startsWith(`${s}/`)) ?? "default";
