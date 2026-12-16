// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Places for tests. An album's places come only from its uploaded photos, so the real albums may
// have none yet: these give a few albums places for one test, as the upload helper writes them.
import { onTestFinished } from "vitest";
import { content, type Work } from "../../src/lib/content";
import { countriesOf, type Country } from "../../src/lib/places";
import { buildWork } from "./builders";

type Places = NonNullable<Work["places"]>;

/** A photo key the media list has, for a place's photos. */
export const PLACE_PHOTO = "studio/albums/antarctica/01";

const ROME = { name: "Rome", country: "Italy", pin: [41.89, 12.51] as [number, number] };
const NAPLES = { name: "Naples", country: "Italy", pin: [40.85, 14.27] as [number, number] };
const PETRA = { name: "Petra", country: "Jordan", pin: [30.33, 35.44] as [number, number] };

/** Two made-up albums: one in two Italian towns, with a photo in Rome, and one in Jordan. */
export const PLACE_WORKS: readonly Work[] = [
  buildWork({
    slug: "italy-trip",
    title: "Italy trip",
    photos: [PLACE_PHOTO],
    places: [
      { ...NAPLES, photos: [] },
      { ...ROME, photos: [PLACE_PHOTO] },
    ],
  }),
  buildWork({ slug: "jordan-trip", title: "Jordan trip", places: [{ ...PETRA, photos: [] }] }),
];

/** The made-up albums' countries: Italy, split into two places, and Jordan. */
export const PLACE_COUNTRIES: readonly Country[] = countriesOf(PLACE_WORKS);

/** The real albums given places for a test: Italy in Naples then Rome, Jordan in Petra. */
const REAL: Readonly<Record<string, Places>> = {
  "italy-2023": [
    { ...NAPLES, photos: [] },
    { ...ROME, photos: [] },
  ],
  "jordan-2026": [{ ...PETRA, photos: [] }],
};

/** Gives a few real albums places until the test ends. */
export const withPlaces = (): void => {
  const before = new Map<Work, Work["places"]>();
  for (const [slug, places] of Object.entries(REAL)) {
    const w = content.studio.find((s) => s.slug === slug) as Work;
    before.set(w, w.places);
    (w as { places?: Places }).places = places;
  }
  onTestFinished(() => {
    for (const [w, places] of before) (w as { places?: Places | undefined }).places = places;
  });
};
