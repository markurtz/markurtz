// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small HTML helpers shared by every template, ported from the mock's `src/html.mjs`: escaping,
 * relative links, responsive images and films. Every link is relative to the page that
 * holds it, so the built site works under `/markurtz/` today and at the domain later.
 *
 * @module
 */

import type { ImageMetadata } from "astro";
import { localPhoto } from "./assets";
import { placeholderImage } from "./placeholders";
import { MEDIA_BASE } from "./config";
import {
  FILM_COPIES,
  filmFile,
  hdrFile,
  imageFile,
  posterFile,
  versionOf,
} from "@markurtz/media-contract/files";
import { content, imageByKey } from "./content";
import { markHeld, unmark } from "./held";

export { unmark };
import { YT_THUMB_SIZE, ytThumb } from "./youtube";

import { esc } from "./escape";

export { esc };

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

/** A film's poster as an image key, for a place that shows one picture of a work with no photo. */
export const posterKey = (filmKey: string): string => `${filmKey}-poster`;

/** The film a poster key (`<film key>-poster`) belongs to, if it is one. */
export const posterFilm = (key: string): (typeof content.media.films)[number] | undefined =>
  key.endsWith("-poster") ? content.media.films.find((f) => posterKey(f.key) === key) : undefined;

/** Width and height of an image, for layout math such as justified photo rows. */
export const dims = (key: string): [number, number] => {
  if (ytThumb(key)) return [YT_THUMB_SIZE.width, YT_THUMB_SIZE.height];
  const film = posterFilm(key);
  if (film) return [film.width, film.height];
  const image = imageByKey(key);
  return [image.width, image.height];
};

/**
 * A film's MP4s and poster: its 1080p copy, its 4K copy when it has one (for screens wider than
 * 1920 px), and its poster. A placeholder film has no MP4 and shows the placeholder as its poster.
 */
export interface FilmSource {
  readonly src: string | null;
  readonly big: string | null;
  readonly poster: string;
}

/** The widest screen the 1080p copy serves: wider ones play the 4K copy. */
export const BIG_SCREEN = "(min-width: 1921px)";

/** The link helpers for one page. */
export interface PageContext {
  /** The page's path inside the site, such as `professional/research/`. */
  readonly path: string;
  /** The way back to the site's root from this page, such as `../../`. */
  readonly root: string;
  /** A relative link to a site path; folders end in `/`. */
  href(to?: string): string;
  /** A relative link to a fixed-address file in public/, such as `favicon.svg`. */
  asset(path: string): string;
  /** The address of an image's largest file, or of a film's poster by its poster key. */
  src(key: string): string;
  /** A film's MP4 and poster. */
  film(key: string): FilmSource;
}

/** An image's attributes: its largest file, its srcset when it has several sizes, and its size. */
export interface ImgAttrs {
  readonly src: string;
  readonly srcset: string | undefined;
  /** An HDR photo's HDR copies, as a srcset, for the large views to offer HDR screens. */
  readonly hdrSrcset?: string | undefined;
  readonly width: number;
  readonly height: number;
}

/**
 * A photo kept in this repo, by key. A placeholder is a placeholder even when a file
 * of its name is here, so every image helper checks the placeholder first.
 *
 * @param key The image's key, or a `yt-` key.
 * @returns The imported file, or undefined for a placeholder, a thumbnail or a photo on the host.
 */
export const repoPhoto = (key: string): ImageMetadata | undefined =>
  ytThumb(key) || posterFilm(key) || imageByKey(key).placeholder ? undefined : localPhoto(key);

/**
 * The attributes of one image by key, relative to a page.
 *
 * @param ctx The page's link helpers.
 * @param key The image's key, or a `yt-` key.
 * @returns Where it loads from and its size.
 */
export const imgAttrs = (ctx: PageContext, key: string): ImgAttrs => {
  if (ytThumb(key)) return { src: ctx.src(key), srcset: undefined, ...YT_THUMB_SIZE };
  const film = posterFilm(key);
  if (film) return { src: ctx.src(key), srcset: undefined, width: film.width, height: film.height };
  const local = repoPhoto(key);
  if (local) return { src: local.src, srcset: undefined, width: local.width, height: local.height };
  const image = imageByKey(key);
  const media = MEDIA_BASE;
  const set = (file: typeof imageFile): string =>
    image.widths.map((w) => `${media}${file(key, versionOf(image), w)} ${w}w`).join(", ");
  return {
    src: ctx.src(key),
    srcset: image.widths.length > 1 && !image.placeholder ? set(imageFile) : undefined,
    ...(image.hdr && !image.placeholder ? { hdrSrcset: set(hdrFile) } : {}),
    width: image.width,
    height: image.height,
  };
};

/**
 * An HDR photo's largest HDR copy, which the viewer shows on HDR screens in place of the largest
 * WebP; nothing for any other photo.
 */
export const hdrSrc = (key: string): string | undefined => {
  if (ytThumb(key) || posterFilm(key) || repoPhoto(key)) return undefined;
  const image = imageByKey(key);
  return image.hdr && !image.placeholder
    ? `${MEDIA_BASE}${hdrFile(key, versionOf(image), Math.max(...image.widths))}`
    : undefined;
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
  const media = MEDIA_BASE;
  const href = (to = ""): string => {
    if (/^[a-z]+:/i.test(to) || to.startsWith("#")) return to;
    const target = `${root}${to}`;
    return target === "" ? "./" : target.startsWith("?") ? `./${target}` : target;
  };
  const src = (key: string): string => {
    const thumb = ytThumb(key);
    if (thumb) return thumb;
    const poster = posterFilm(key);
    if (poster) return film(poster.key).poster;
    const image = imageByKey(key);
    if (image.placeholder) return placeholderImage(key).src;
    const local = repoPhoto(key);
    if (local) return local.src;
    return `${media}${imageFile(key, versionOf(image), Math.max(...image.widths))}`;
  };
  const film = (key: string): FilmSource => {
    const record = content.media.films.find((f) => f.key === key);
    if (!record) throw new Error(`No film "${key}" in any media record`);
    if (record.placeholder) return { src: null, big: null, poster: placeholderImage(key).src };
    const v = versionOf(record);
    const [small = FILM_COPIES[0], ...bigger] = record.copies.toSorted((a, b) => a - b);
    const big = bigger.at(-1);
    return {
      src: `${media}${filmFile(key, v, small)}`,
      big: big ? `${media}${filmFile(key, v, big)}` : null,
      poster: `${media}${posterFile(key, v)}`,
    };
  };
  return { path, root, href, asset: (p) => `${root}${p}`, src, film };
};
