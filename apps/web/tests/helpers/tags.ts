// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Photo tags for page tests: two fixture albums added to the repo's own, their photos tagged
// penguin (and one aurora), and site.yaml's labels listing those tags. The fixtures live only here; the
// site's own photos carry no tags yet, so a built site shows nothing about tags.
import { getCollection } from "./astro-content";
import { albumEntry, buildRecord, buildRecordFile } from "./builders";
import { withCollections } from "./content";

/**
 * The fixture albums, older than every album of the repo's: South comes first in Studio's order
 * (it is newer), though it is named second.
 */
export const TAG_ALBUMS = {
  north: { slug: "tag-north", title: "Tag North", region: "Europe", date: "1990-01-02" },
  south: { slug: "tag-south", title: "Tag South", region: "Polar", date: "1990-01-03" },
} as const;

/** Every photo the fixtures may tag, by album and number, with its tags. */
const PHOTOS: readonly [album: string, n: number, what: readonly string[]][] = [
  ["tag-north", 1, ["penguin", "aurora"]],
  ["tag-south", 1, ["penguin"]],
  ["tag-south", 2, ["penguin"]],
];

/**
 * Imports a module fresh over the repo's content with the fixture albums added.
 *
 * @param penguins How many of the fixture photos carry the penguin tag (3 by default), in the
 *   order North 1, South 1, South 2: below 3 the filter does not offer it.
 * @param load Imports the module, such as `() => import("./pages")`.
 */
export const withTaggedPhotos = async <T>(penguins: number, load: () => Promise<T>): Promise<T> => {
  const records = Object.values(TAG_ALBUMS).map((w) => ({
    id: `studio/albums/${w.slug}`,
    data: buildRecord({
      files: PHOTOS.flatMap(([album, n, what], i) =>
        album === w.slug
          ? [
              buildRecordFile({
                n,
                alt: `A fixture photo, studio/albums/${album}/0${n}.`,
                tags: { what: what.filter((s) => s !== "penguin" || i < penguins) },
              }),
            ]
          : [],
      ),
    }),
  }));
  const [studio, media, [labels]] = await Promise.all([
    getCollection("studio"),
    getCollection("media"),
    getCollection("labels"),
  ]);
  const own = labels?.data as { media: Record<string, string[]> };
  return withCollections(
    {
      studio: [
        ...studio,
        ...Object.values(TAG_ALBUMS).map(({ slug, ...page }) => albumEntry(slug, page)),
      ],
      media: [...media, ...records],
      labels: { ...own, media: { ...own.media, what: ["penguin", "aurora"] } },
    },
    load,
  );
};
