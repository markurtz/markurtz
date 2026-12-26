// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's addresses and lines: every photo and film has its own page and embed page, and
 * each work's pages share the lines worked out here.
 *
 * @module
 */

import { useTranslations } from "../i18n/utils";
import { fill } from "./cards";
import { absolute } from "./config";
import { COMING_SOON, content, workPath, type Work } from "./content";

export { workPath };
import type { Media } from "./content/schema";
import { shortDay } from "./dates";
import { plain, type PageContext } from "./html";

const t = useTranslations();

/** A Studio item: a 1-based photo number, or the work's film. */
export type Which = number | "film";

/**
 * The items a work's pages list, film first. Works shown as a YouTube video have none, and so does
 * an album with nothing uploaded: a page for its placeholder would only be a thin page in search.
 */
export const studioItemsOf = (s: Work): Which[] =>
  s.yt || comingSoon(s)
    ? []
    : [...(s.film ? (["film"] as const) : []), ...s.photos.map((_, i) => i + 1)];

/** An item's film, when it is the work's film, and its photo's media key, when it is a photo. */
export const itemMedia = (
  s: Work,
  which: Which,
): { readonly film: Work["film"] | undefined; readonly key: string | undefined } => ({
  film: which === "film" ? s.film : undefined,
  key: typeof which === "number" ? (s.photos[which - 1] as string) : undefined,
});

/**
 * An item's part of its address: `film`, or a photo's permanent number, the last part of its media
 * key (`studio/albums/<album>/07` is `07`), which never changes when photos are added, removed or
 * reordered. A photo kept elsewhere on the media host falls back to its place in the album.
 */
export const itemSlug = (s: Work, which: Which): string => {
  if (which === "film") return "film";
  const own = (s.photos[which - 1] ?? "").slice(`studio/albums/${s.slug}/`.length);
  return (s.photos[which - 1] ?? "").startsWith(`studio/albums/${s.slug}/`) && /^\d+$/.test(own)
    ? own
    : String(which);
};

/**
 * Every photo's and film's own page, as a route's paths: its album and its part of the address,
 * with the work and the item for the page. The embed pages are the same list.
 */
export const studioItemPaths = (): {
  params: { slug: string; which: string };
  props: { s: Work; which: Which };
}[] =>
  content.studio.flatMap((s) =>
    studioItemsOf(s).map((which) => ({
      params: { slug: s.slug, which: itemSlug(s, which) },
      props: { s, which },
    })),
  );

/** A Studio item's path inside the site. */
export const itemPath = (s: Work, which: Which): string => `${workPath(s)}${itemSlug(s, which)}/`;

/** An item's public page, embed page and link from the current page. */
export interface ItemLink {
  readonly page: string;
  readonly embed: string;
  readonly local: string;
}

/** The public page, embed page and local link for each item of a work, from one page. */
export const itemLinks =
  (ctx: PageContext, s: Work) =>
  (which: Which): ItemLink => ({
    page: absolute(itemPath(s, which)),
    embed: absolute(`embed/${itemPath(s, which)}`),
    local: ctx.href(itemPath(s, which)),
  });

/**
 * How a photo was taken, for its own page: the day, camera, lens and settings the media helper
 * recorded, each left out when it's unknown.
 *
 * @returns The parts in order, or none for a photo with no details.
 */
export const photoDetails = (
  m: Partial<Pick<Media["images"][number], "taken" | "camera" | "lens" | "exposure">> | undefined,
): string[] => {
  const e = m?.exposure;
  return [
    m?.taken && shortDay(m.taken),
    m?.camera,
    m?.lens,
    e?.focal && fill("item.focal", { n: e.focal }),
    e?.aperture && fill("item.aperture", { n: e.aperture }),
    e?.shutter && fill("item.shutter", { t: e.shutter.replace(/s$/, "") }),
    e?.iso && fill("item.iso", { n: e.iso }),
  ].filter((part): part is string => Boolean(part));
};

/** Whether an album has nothing uploaded yet and shows only the coming-soon placeholder. */
export const comingSoon = (s: Work): boolean =>
  s.photos.length === 1 && s.photos[0] === COMING_SOON;

/** Works with something to show first, then those still to come, each group in its own order. */
export const photosFirst = <T>(list: readonly T[], work: (item: T) => Work): T[] =>
  list.toSorted((a, b) => Number(comingSoon(work(a))) - Number(comingSoon(work(b))));

/** An album's photos as a count: "1 photo", "6 photos", or "Photos coming soon". */
export const photoCount = (s: Work): string =>
  comingSoon(s)
    ? t("studio.photosSoon")
    : fill(s.photos.length === 1 ? "studio.photo" : "studio.photos", { n: s.photos.length });

/** A place as it reads mid-sentence: "the Antarctic Peninsula", "south and west Iceland". */
const midSentence = (place: string): string =>
  place.replace(/^(The|South) /, (w) => w.toLowerCase());

/** A work page's description: "{title}: moments from my trip to {place}.", or for an album of many
 * trips "{title}: moments from {place}." */
export const workDescription = (s: Work): string =>
  fill(s.manyTrips ? "studio.descMany" : "studio.desc", {
    title: s.title,
    place: midSentence(s.place),
  });

/** A photo's alternative text: "Title, photo 3 of 12". */
export const photoAlt = (s: Work, n: number): string =>
  fill("studio.photoOf", { title: s.title, n, total: s.photos.length });

/** An item's name on its page: "Film", or "Photo 3 of 12". */
export const itemName = (s: Work, which: Which): string =>
  which === "film" ? t("item.film") : fill("item.photo", { n: which, total: s.photos.length });

/** An item's media record: its photo's, or its film's. */
export const itemRecord = (
  s: Work,
  which: Which,
  media: Pick<Media, "images" | "films"> = content.media,
): Omit<Media["images"][number], "widths"> | undefined =>
  which === "film"
    ? s.film && media.films.find((f) => f.key === s.film?.key)
    : media.images.find((i) => i.key === s.photos[which - 1]);

/**
 * An item page's title: its headline when it has one, else "Title, film" or "Title, photo 3".
 *
 * @param media The media records (for tests).
 */
export const itemTitle = (s: Work, which: Which, media?: Pick<Media, "images" | "films">): string =>
  itemRecord(s, which, media)?.headline ??
  (which === "film"
    ? fill("item.titleFilm", { title: s.title })
    : fill("item.titlePhoto", { title: s.title, n: which }));

/** An item page's description. */
export const itemDescription = (s: Work, which: Which): string =>
  which === "film"
    ? fill("item.descFilm", { title: plain(s.title), place: plain(s.place) })
    : fill("item.descPhoto", {
        n: which,
        total: s.photos.length,
        title: plain(s.title),
        place: plain(s.place),
      });

/** An item's alternative text. */
export const itemAlt = (s: Work, which: Which): string =>
  which === "film" ? fill("studio.film", { title: s.title }) : photoAlt(s, which);
