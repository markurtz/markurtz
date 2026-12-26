// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Studio's places, all from the albums: each album's `places` list (written by the upload helper)
 * gives the names, countries and town pins, so there's no list of places to keep up. A country gets
 * a page; a place inside it gets one only when the country has two or more, so no page repeats the
 * one above it.
 *
 * @module
 */

import { COMING_SOON, content, type Work } from "./content";
import { slug } from "./html";

/** A pin: latitude, longitude. */
export type Pin = readonly [lat: number, lon: number];

/** One place: a town, park or area, with every album and photo taken there. */
export interface Place {
  readonly name: string;
  readonly slug: string;
  readonly country: string;
  readonly countrySlug: string;
  readonly pin: Pin;
  readonly albums: readonly Work[];
  /** Photo keys by album slug. */
  readonly photos: Readonly<Record<string, readonly string[]>>;
}

/** One country or region, with its places. */
export interface Country {
  readonly name: string;
  readonly slug: string;
  readonly places: readonly Place[];
  readonly albums: readonly Work[];
  /** Whether its places get pages of their own: two or more of them. */
  readonly split: boolean;
}

/**
 * Every place, grouped by country, from the public albums.
 *
 * @param works The albums, newest first.
 * @returns The countries by name, each with its places by name.
 */
export const countriesOf = (works: readonly Work[] = content.studio): Country[] => {
  const byCountry = new Map<
    string,
    Map<string, { pin: Pin; albums: Work[]; photos: Record<string, string[]> }>
  >();
  for (const w of works)
    for (const p of w.places ?? []) {
      if (!p.country || !p.pin) continue;
      const places = byCountry.get(p.country) ?? new Map();
      byCountry.set(p.country, places);
      const place = places.get(p.name) ?? {
        pin: p.pin as Pin,
        albums: [],
        photos: {},
      };
      places.set(p.name, place);
      if (!place.albums.includes(w)) place.albums.push(w);
      place.photos[w.slug] = [...(place.photos[w.slug] ?? []), ...p.photos];
    }
  return [...byCountry]
    .map(([name, places]) => {
      const list = [...places]
        .map(([pname, p]) => ({
          name: pname,
          slug: slug(pname),
          country: name,
          countrySlug: slug(name),
          pin: p.pin,
          albums: p.albums,
          photos: p.photos,
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
      const albums = works.filter((w) => list.some((p) => p.albums.includes(w)));
      return {
        name,
        slug: slug(name),
        places: list,
        albums,
        split: list.length > 1,
      };
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));
};

/** The path of a country's page, or of a place's inside it. */
export const placePath = (country: Country | Place, place?: Place): string =>
  "places" in country
    ? `studio/places/${country.slug}/${place ? `${place.slug}/` : ""}`
    : `studio/places/${country.countrySlug}/${country.slug}/`;

/** An album's places on the map, each with its country, in the order they're listed. */
export const placesOf = (
  w: Work,
  countries: readonly Country[] = countriesOf(),
): { country: Country; place: Place }[] =>
  (w.places ?? []).flatMap((listed) => {
    const country = countries.find((c) => c.name === listed.country);
    const place = country?.places.find((p) => p.name === listed.name && p.albums.includes(w));
    return country && place ? [{ country, place }] : [];
  });

/** The name a place goes by on a map or a chip: its town and country when its country is split, else its country. */
export const placeLabel = (country: Country, place: Place): string =>
  country.split ? `${place.name}, ${country.name}` : country.name;

/** The page a place opens: its own when its country is split, else its country's. */
export const placeHref = (country: Country, place: Place): string =>
  country.split ? placePath(country, place) : placePath(country);

/** How many photos a place has, across its albums. */
export const photosAt = (p: Place): number => Object.values(p.photos).flat().length;

/**
 * How many photos the public albums hold, and how many of them have a place on the map: a town
 * with a country and a pin. A coming-soon placeholder or a video's thumbnail isn't a photo.
 */
export const photoCount = (
  works: readonly Work[] = content.studio,
  countries: readonly Country[] = countriesOf(works),
): { photos: number; located: number } => ({
  photos: works.flatMap((w) => w.photos).filter((k) => k !== COMING_SOON && !k.startsWith("yt-"))
    .length,
  located: countries.flatMap((c) => c.places).reduce((n, p) => n + photosAt(p), 0),
});
