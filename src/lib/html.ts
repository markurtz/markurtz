// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small HTML helpers shared by every template, ported from the mock's `src/html.mjs`: escaping,
 * relative links, responsive images and films (N-132). Every link is relative to the page that
 * holds it, so the built site works under `/markurtz/` today and at the domain later.
 *
 * @module
 */

import { MEDIA_BASE } from "./config";
import { content, imageByKey } from "./content";
import { markHeld, unmark } from "./held";

export { unmark };
import { YT_THUMB_SIZE, ytThumb } from "./youtube";

export { icon } from "./icons";

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes text for safe use in HTML content and double-quoted attributes. */
export const esc = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

/** Content text as HTML: escaped, with its held marks shown (src/lib/held.ts). */
export const heldText = (value: unknown): string => markHeld(esc(value));

/** Content HTML with its held marks shown: for values that already hold markup. */
export const heldHtml = (html: string): string => markHeld(html);

/** Renders content text: escaped, with **name** in bold (used for Mark in author lists). */
export const t = (value: unknown): string => esc(value).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

/** The plain text of a content value, for search indexes, titles and attributes. */
export const plain = (value: unknown): string => String(value ?? "").replace(/\*\*/g, "");

/** Turns a label into a URL-safe token, so filters can live in the query string. */
export const slug = (value: unknown): string =>
  plain(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

/** Formats an ISO date as "Nov 2025", the brand's date style. */
export const month = (iso: string): string =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** Formats an ISO date as "November 2, 2026" for article bylines. */
export const longDate = (iso: string): string =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** Width and height of an image, for layout math such as justified photo rows. */
export const dims = (key: string): [number, number] => {
  if (ytThumb(key)) return [YT_THUMB_SIZE.width, YT_THUMB_SIZE.height];
  const image = imageByKey(key);
  return [image.width, image.height];
};

/** Options for one responsive image. */
export interface ImgOptions {
  /** Alternative text; empty for decorative images. */
  readonly alt?: string;
  /** The `sizes` attribute. */
  readonly sizes?: string;
  /** The page's main image: loaded first and never lazily. */
  readonly priority?: boolean;
  /** A class for the img element. */
  readonly cls?: string;
}

/** A film's MP4 and poster. A placeholder film has no MP4 and shows the placeholder as its poster. */
export interface FilmSource {
  readonly src: string | null;
  readonly poster: string;
}

/** The image every placeholder photo and film shows until its file is uploaded. */
export const PLACEHOLDER = "media/placeholder.svg";

/** The link helpers for one page. */
export interface PageContext {
  /** The page's path inside the site, such as `professional/research/`. */
  readonly path: string;
  /** The way back to the site's root from this page, such as `../../`. */
  readonly root: string;
  /** A relative link to a site path; folders end in `/`. */
  href(to?: string): string;
  /** A relative link to a file in the site's static folder, such as `media/art/mark/mark.svg`. */
  asset(path: string): string;
  /** The address of an image's largest file. */
  src(key: string): string;
  /** A responsive image with its space reserved. Lazy unless it is the page's main image. */
  img(key: string, options?: ImgOptions): string;
  /** A film's MP4 and poster. */
  film(key: string): FilmSource;
}

/** An image's attributes: its largest file, its srcset when it has several sizes, and its size. */
export interface ImgAttrs {
  readonly src: string;
  readonly srcset: string | undefined;
  readonly width: number;
  readonly height: number;
}

/**
 * The attributes of one image by key, relative to a page.
 *
 * @param ctx The page's link helpers.
 * @param key The image's key in content/media.yaml, or a `yt-` key.
 * @returns Where it loads from and its size.
 */
export const imgAttrs = (ctx: PageContext, key: string): ImgAttrs => {
  if (ytThumb(key)) return { src: ctx.src(key), srcset: undefined, ...YT_THUMB_SIZE };
  const image = imageByKey(key);
  const media = MEDIA_BASE || ctx.asset("media/");
  return {
    src: ctx.src(key),
    srcset:
      image.widths.length > 1 && !image.placeholder
        ? image.widths.map((w) => `${media}${key}-${w}.webp ${w}w`).join(", ")
        : undefined,
    width: image.width,
    height: image.height,
  };
};

/** How deep a page is: the number of folders between it and the root. */
const depthOf = (path: string): number =>
  path.split("/").filter(Boolean).length - (/\.\w+$/.test(path) ? 1 : 0);

/**
 * Creates the link helpers for one page.
 *
 * @param path The page's path inside the site, such as `professional/research/` (empty for home).
 * @returns Its helpers, every one relative to that page.
 */
export const pageContext = (path: string): PageContext => {
  const root = "../".repeat(depthOf(path));
  const media = MEDIA_BASE || `${root}media/`;
  const href = (to = ""): string => {
    if (/^[a-z]+:/i.test(to) || to.startsWith("#")) return to;
    const target = `${root}${to}`;
    return target === "" ? "./" : target.startsWith("?") ? `./${target}` : target;
  };
  const placeholder = `${root}${PLACEHOLDER}`;
  const src = (key: string): string => {
    const thumb = ytThumb(key);
    if (thumb) return thumb;
    const image = imageByKey(key);
    if (image.placeholder) return placeholder;
    return `${media}${key}-${Math.max(...image.widths)}.webp`;
  };
  const img = (
    key: string,
    { alt = "", sizes = "100vw", priority = false, cls = "" }: ImgOptions = {},
  ): string => {
    // A YouTube thumbnail has one size and no srcset.
    const image = ytThumb(key) ? { ...YT_THUMB_SIZE, widths: [] } : imageByKey(key);
    const set =
      image.widths.length > 1 && !("placeholder" in image && image.placeholder)
        ? ` srcset="${image.widths.map((w) => `${media}${key}-${w}.webp ${w}w`).join(", ")}" sizes="${sizes}"`
        : "";
    return `<img${cls ? ` class="${cls}"` : ""} src="${src(key)}"${set} width="${image.width}" height="${image.height}" alt="${esc(alt)}" decoding="async" ${
      priority ? 'fetchpriority="high"' : 'loading="lazy"'
    }>`;
  };
  const film = (key: string): FilmSource => {
    const record = content.media.films.find((f) => f.key === key);
    if (!record) throw new Error(`No film "${key}" in content/media.yaml`);
    if (record.placeholder) return { src: null, poster: placeholder };
    return { src: `${media}${key}.mp4`, poster: `${media}${key}-poster.jpg` };
  };
  return { path, root, href, asset: (p) => `${root}${p}`, src, img, film };
};
