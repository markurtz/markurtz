// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's addresses and lines: every photo and film has its own page and embed page, and
 * each work's pages share the lines worked out here.
 *
 * @module
 */

import { useTranslations } from "../i18n/utils";
import { fill, stPlace } from "./cards";
import { absolute } from "./config";
import { COMING_SOON, content, workPath, type Work } from "./content";

export { workPath };
import type { Media, TagGroup } from "./content/schema";
import { plain, type PageContext } from "./html";
import type { Moment } from "./gallery";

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

/** A capture time's calendar day where it was taken, such as "Dec 28, 2024". */
const takenDay = (taken: string): string =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${taken.slice(0, 10)}T00:00:00Z`));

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
    m?.taken && takenDay(m.taken),
    m?.camera,
    m?.lens,
    e?.focal && fill("item.focal", { n: e.focal }),
    e?.aperture && fill("item.aperture", { n: e.aperture }),
    e?.shutter && fill("item.shutter", { t: e.shutter.replace(/s$/, "") }),
    e?.iso && fill("item.iso", { n: e.iso }),
  ].filter((part): part is string => Boolean(part));
};

/** When a work was shot: its dates. */
export const workWhen = (s: Work): string => s.dates;

/** The header line on a work page: place · month year · what's inside. */
export const workMeta = (s: Work): string =>
  `${stPlace(s, false)} · ${workWhen(s)} · ${
    s.yt
      ? t("studio.metaFilm")
      : s.film
        ? fill("studio.metaFilmAnd", { n: s.photos.length })
        : photoCount(s)
  }`;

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

/** The local calendar day a capture time falls on, by its own offset. */
const dayOf = (taken: string): string => taken.slice(0, 10);

/**
 * A capture time as an instant, for ordering. A time with no offset is read as UTC, so the order
 * never depends on the time zone of the machine running the build.
 */
const instant = (taken: string): number =>
  Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(taken) ? taken : `${taken}Z`);

/** Whole days from one `YYYY-MM-DD` to another. */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * A trip's photos as days. A photo with a capture time in its record goes under
 * the calendar day it was taken where it was taken (its own offset), numbered from the trip's
 * earliest such day ("Day 1", "Day 3" after a day with none), in time order within the day. A trip
 * across time zones can take a later photo on an earlier local day, so days come from the dates and
 * never from the order. Photos with no time yet (placeholders) follow as stand-in days of two.
 *
 * @param keys The photos to show.
 * @param offset The number of the first one, less one.
 * @param takenOf A photo's capture time, if it has one.
 */
export const storyDays = (
  keys: readonly string[],
  offset: number,
  takenOf: (key: string) => string | undefined = (key) =>
    content.media.images.find((i) => i.key === key)?.taken,
): Moment[] => {
  if (keys.length === 1 && keys[0] === COMING_SOON)
    return [
      {
        id: "day-1",
        label: t("studio.photosSoon"),
        sub: "",
        at: 0,
        items: [{ key: COMING_SOON, n: offset }],
      },
    ];
  const items = keys.map((key, i) => ({ key, n: i + offset, taken: takenOf(key) }));
  const withTime = items.filter(
    (it): it is typeof it & { taken: string } => it.taken !== undefined,
  );
  const first = withTime.map((it) => dayOf(it.taken)).toSorted()[0] ?? "";
  const timed = withTime
    .map(({ key, n, taken }) => ({ key, n, taken, day: daysBetween(first, dayOf(taken)) + 1 }))
    .toSorted((a, b) => a.day - b.day || instant(a.taken) - instant(b.taken));
  const days: { day: number; items: { key: string; n: number }[] }[] = [];
  for (const { key, n, day } of timed) {
    const last = days.at(-1);
    if (last?.day === day) last.items.push({ key, n });
    else days.push({ day, items: [{ key, n }] });
  }
  const untimed = items.filter((it) => it.taken === undefined).map(({ key, n }) => ({ key, n }));
  for (let i = 0; i < untimed.length; i += 2)
    days.push({ day: (days.at(-1)?.day ?? 0) + 1, items: untimed.slice(i, i + 2) });
  return days.map((d, i) => ({
    id: `day-${d.day}`,
    label: fill("studio.day", { n: d.day }),
    sub: fill(d.items.length === 1 ? "studio.dayPhoto" : "studio.dayPhotos", { n: d.items.length }),
    at: days.length > 1 ? i / (days.length - 1) : 0,
    items: d.items,
  }));
};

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

/** An album's tags, by group: exactly the ones its photos and film carry. */
export type AlbumTags = Readonly<Record<TagGroup, readonly string[]>>;

/**
 * Works out an album's tags from its photos and film, so nothing extra is kept. Nothing shows them
 * in 0.1.0; 0.2's filter reads them.
 *
 * @param s The album.
 * @param media The media list.
 * @returns Each group's tags, sorted, with no repeats.
 */
export const albumTags = (s: Work, media: Media): AlbumTags => {
  const keys = new Set([...s.photos, ...(s.film ? [s.film.key] : [])]);
  const entries = [...media.images, ...media.films].filter((m) => keys.has(m.key));
  const group = (g: TagGroup): string[] =>
    [...new Set(entries.flatMap((m) => m.tags?.[g] ?? []))].toSorted((a, b) => a.localeCompare(b));
  return { who: group("who"), what: group("what"), scene: group("scene") };
};
