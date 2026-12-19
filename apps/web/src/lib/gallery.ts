// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the photo galleries show: one photo, one moment on a timeline, and the words each photo's
 * share buttons copy.
 *
 * @module
 */

import { fill } from "./cards";
import { esc, plain, type FilmSource } from "./html";
import { OWNER } from "./config";

/** One photo in a gallery: its key and its 0-based number in the work. */
export interface GalleryItem {
  readonly key: string;
  readonly n: number;
}

/** One moment on a photo timeline. */
export interface Moment {
  readonly id: string;
  readonly label: string;
  readonly sub?: string;
  readonly at: number;
  readonly items: readonly GalleryItem[];
}

/** The width of an embed's frame. */
export const EMBED_WIDTH = 960;

/** Who a photo or film is by, and its license, as its credit names them. */
export interface Attribution {
  /** Who took it: the record's creator, else the site's owner. */
  readonly creator?: string | undefined;
  /** Its license: the record's, else the license every public photo and film carries. */
  readonly license?: string | undefined;
}

/** The license public photos and films carry when their record names none. */
export const PUBLIC_LICENSE = "CC BY-NC 4.0";

/**
 * The iframe the Embed button copies, into someone else's page, so every value in it is escaped.
 *
 * @param embed The item's embed page, absolute.
 * @param title The item's title.
 * @param ratio Width over height.
 * @param by Who it is by, when the record names someone else.
 */
export const embedFrame = (
  embed: string,
  title: string,
  ratio: number,
  by: Attribution = {},
): string => {
  const h = Math.round(EMBED_WIDTH / ratio);
  const name = fill("share.frameTitle", { title: plain(title), creator: by.creator ?? OWNER });
  return `<iframe src="${esc(embed)}" width="${EMBED_WIDTH}" height="${h}" style="border:0;width:100%;height:auto;aspect-ratio:${EMBED_WIDTH}/${h}" title="${esc(name)}" loading="lazy" allowfullscreen></iframe>`;
};

/** The credit line the More menu copies: who it is by and its license, from its record. */
export const creditLine = (
  title: string,
  film: boolean,
  url: string,
  by: Attribution = {},
): string =>
  fill("share.credit", {
    title: plain(title),
    kind: fill(film ? "share.film" : "share.photo", {}),
    creator: by.creator ?? OWNER,
    license: by.license ?? PUBLIC_LICENSE,
    url,
  });

export { RATIO_MAX, RATIO_MIN, RATIO_STEPS, gridClass, gridSizes, ratioClass } from "./ratio";

/**
 * A gallery's film for the viewer, as data attributes on the gallery: its copies, its poster and,
 * when the film has a page, that page's address. None when there is no film to play.
 *
 * @param f The film's files, or null when the gallery has no film.
 * @param page The film's own page, if it has one.
 */
export const filmAttrs = (
  f: FilmSource | null,
  page?: string | undefined,
): Record<string, string> =>
  f?.src
    ? {
        "data-film": f.src,
        ...(f.big ? { "data-film-big": f.big } : {}),
        "data-film-poster": f.poster,
        ...(page ? { "data-film-link": page } : {}),
      }
    : {};
