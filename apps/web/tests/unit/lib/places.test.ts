// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Studio's places, from the albums: grouped by country, a country with several places split into
// pages, and the addresses of each.
import { describe, expect, test } from "vitest";
import type { Work } from "../../../src/lib/content";
import {
  countriesOf,
  photoCount,
  photosAt,
  placeHref,
  placeLabel,
  placePath,
  placesOf,
} from "../../../src/lib/places";
import { buildWork } from "../../helpers/builders";

const a = buildWork({
  slug: "a",
  places: [
    {
      name: "Rome",
      country: "Italy",
      pin: [41.9, 12.5],
      photos: ["studio/a/01"],
    },
    { name: "Naples", country: "Italy", pin: [40.85, 14.27], photos: [] },
    { name: "Nowhere", country: "", pin: [0, 0], photos: [] },
  ],
} as Partial<Work>);
const b = buildWork({
  slug: "b",
  places: [
    {
      name: "Rome",
      country: "Italy",
      pin: [41.9, 12.5],
      photos: ["studio/b/02"],
    },
    {
      name: "Rome",
      country: "Italy",
      pin: [41.9, 12.5],
      photos: ["studio/b/03"],
    },
    { name: "Petra", country: "Jordan", pin: [30.33, 35.44], photos: [] },
  ],
} as Partial<Work>);
const c = buildWork({ slug: "c" } as Partial<Work>);
/** An album with these photos. */
const shot = (w: Work, photos: string[]): Work => ({ ...w, photos });

describe("places", { tags: ["sanity"] }, () => {
  test("groups the albums' places by country, by name, splitting countries with several", () => {
    const [italy, jordan] = countriesOf([a, b, c]);
    expect(italy?.name).toBe("Italy");
    expect(italy?.split).toBe(true);
    expect(italy?.places.map((p) => p.name)).toEqual(["Naples", "Rome"]);
    const rome = italy?.places[1];
    expect(rome?.albums.map((w) => w.slug)).toEqual(["a", "b"]);
    expect(rome?.photos).toEqual({
      a: ["studio/a/01"],
      b: ["studio/b/02", "studio/b/03"],
    });
    expect(jordan?.split).toBe(false);
    expect(jordan?.albums.map((w) => w.slug)).toEqual(["b"]);
  });

  test("gives each country and place its address, and an album its places in its own order", () => {
    const countries = countriesOf([a, b]);
    const [italy, jordan] = countries as [(typeof countries)[number], (typeof countries)[number]];
    const naples = italy.places[0] as (typeof italy.places)[number];
    expect(placePath(italy)).toBe("studio/places/italy/");
    expect(placePath(italy, naples)).toBe("studio/places/italy/naples/");
    expect(placePath(naples)).toBe("studio/places/italy/naples/");
    expect(placeHref(italy, naples)).toBe("studio/places/italy/naples/");
    expect(placeHref(jordan, jordan.places[0] as (typeof italy.places)[number])).toBe(
      "studio/places/jordan/",
    );
    // A place is named with its country where the country has several, else by its country.
    expect(placeLabel(italy, naples)).toBe("Naples, Italy");
    expect(placeLabel(jordan, jordan.places[0] as (typeof italy.places)[number])).toBe("Jordan");
    expect(placesOf(a, countries).map((p) => p.place.name)).toEqual(["Rome", "Naples"]);
    expect(placesOf(c, countries)).toEqual([]);
  });

  test("counts the photos and how many have a place, leaving out placeholders", () => {
    const works = [
      shot(a, ["studio/a/01", "studio/a/02"]),
      shot(b, ["studio/b/02", "studio/b/03", "studio/b/04"]),
      shot(c, ["site/coming-soon"]),
      shot(buildWork({ slug: "d" } as Partial<Work>), ["yt-abc"]),
    ];
    expect(photoCount(works)).toEqual({ photos: 5, located: 3 });
    const rome = countriesOf(works)[0]?.places.find((p) => p.name === "Rome");
    expect(rome && photosAt(rome)).toBe(3);
  });
});
