// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The footer's license line, page by page: it names the licenses of what the page holds. Code and
 * writing are on every page; a page that shows my photos or films adds their license, and a page
 * with YouTube thumbnails says whose they are. The footer can't see the page above it while it
 * renders, so it writes the line for a page with neither, and {@link withLicenses} rewrites it once
 * the page is whole: the middleware does that for every page the build writes.
 *
 * @module
 */

import { useTranslations } from "../i18n/utils";
import { MEDIA_BASE } from "./config";
import { esc } from "./escape";
import {
  MEDIA_VERSION,
  filmFile,
  hdrFile,
  imageFile,
  posterFile,
} from "@markurtz/media-contract/files";

/** What a page can hold beyond code and writing. */
export type Held = "photos" | "films" | "thumbs";

/** The mark on the footer's license link, whose words {@link withLicenses} writes. */
export const LINE_MARK = "data-licenses";

/** Where the footer starts: everything above it is the page. */
const FOOT = '<footer class="site-foot"';

/** Escapes text for a regular expression. */
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A file name as the media contract makes it, as a pattern: any width or copy, any version. The
 * names are the contract's own, so a change to them there is followed here.
 */
const named = (file: (key: string, version: string, size: number) => string): string =>
  literal(file("", "V", 0).slice(1))
    .replace("0", String.raw`\d+`)
    .replace("V", MEDIA_VERSION.source.replace(/^\^|\$$/g, ""));

/** A photo's file on the media host, and a film's (a copy of it, or its poster). */
const PHOTO_FILE = `(?:${named(imageFile)}|${named(hdrFile)})`;
const FILM_FILE = `(?:${named(filmFile)}|${named(posterFile)})`;

/**
 * What a page's HTML holds: photos (from the media host, the site's own among them), films (their
 * MP4s or posters on the media host) and YouTube thumbnails. Only the page counts, from the end of
 * its head to the footer: the head's preview image is not on the page.
 *
 * @param html The page's whole HTML.
 * @param media Where photos and films are served from.
 */
export const heldIn = (html: string, media: string = MEDIA_BASE): Set<Held> => {
  const head = html.indexOf("</head>");
  const foot = html.indexOf(FOOT);
  const body = html.slice(head < 0 ? 0 : head, foot < 0 ? undefined : foot);
  const held = new Set<Held>();
  const base = literal(media);
  if (new RegExp(`${base}[^"'\\s,)]+/${FILM_FILE}`).test(body)) held.add("films");
  if (new RegExp(`${base}[^"'\\s,)]+/${PHOTO_FILE}`).test(body)) held.add("photos");
  if (/(?:^|["'\s,(=;])https:\/\/i\.ytimg\.com\//.test(body)) held.add("thumbs");
  return held;
};

/**
 * The line's words for what a page holds, in the order the colophon lists them.
 *
 * @param held What the page holds.
 */
export const licenseLine = (held: ReadonlySet<Held>): string => {
  const t = useTranslations();
  const media =
    held.has("photos") && held.has("films")
      ? t("footer.photosFilms")
      : held.has("photos")
        ? t("footer.photos")
        : held.has("films")
          ? t("footer.films")
          : undefined;
  return [
    t("footer.code"),
    media,
    held.has("thumbs") ? t("footer.thumbs") : undefined,
    t("footer.writing"),
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
};

/** The footer's license link and its words. */
const LINE = new RegExp(`(<a [^>]*${LINE_MARK}[^>]*>)[^<]*(</a>)`);

/**
 * A page's HTML with its footer's license line naming what the page holds.
 *
 * @param html The page's whole HTML.
 * @returns The HTML, unchanged when it has no footer line.
 */
export const withLicenses = (html: string): string =>
  html.replace(
    LINE,
    (_, open: string, close: string) => `${open}${esc(licenseLine(heldIn(html)))}${close}`,
  );
