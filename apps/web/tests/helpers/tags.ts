// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Photo tags for page tests: two fixture albums added to the repo's own, their photos tagged
// penguin (and one aurora), and labels.yaml listing those tags. The fixtures live only here; the
// site's own photos carry no tags yet, so a built site shows nothing about tags.
import type { Image, Work } from "../../src/lib/content";
import { getCollection } from "./astro-content";
import { buildImage, buildWork } from "./builders";
import { entriesOf, withCollections } from "./content";

/** The fixture albums: South comes first in Studio's order, though it is named second. */
export const TAG_ALBUMS = {
  north: buildWork({ slug: "tag-north", title: "Tag North", region: "Europe", order: 901 }),
  south: buildWork({ slug: "tag-south", title: "Tag South", region: "Polar", order: 900 }),
} as const;

/** Every photo the fixtures may tag, by key, with its tags. */
const PHOTOS: readonly [key: string, subject: readonly string[]][] = [
  ["studio/tag-north/01", ["penguin", "aurora"]],
  ["studio/tag-south/01", ["penguin"]],
  ["studio/tag-south/02", ["penguin"]],
];

/**
 * Imports a module fresh over the repo's content with the fixture albums added.
 *
 * @param penguins How many of the fixture photos carry the penguin tag (3 by default), in the
 *   order North 1, South 1, South 2: below 3 the filter does not offer it.
 * @param load Imports the module, such as `() => import("./pages")`.
 */
export const withTaggedPhotos = async <T>(penguins: number, load: () => Promise<T>): Promise<T> => {
  const photos = PHOTOS.map(([key, subject], i): Image =>
    buildImage({
      key,
      alt: `A fixture photo, ${key}.`,
      tags: { subject: subject.filter((s) => s !== "penguin" || i < penguins) },
    }),
  );
  const albums: Work[] = Object.values(TAG_ALBUMS).map((w) =>
    buildWork({
      ...w,
      photos: photos.map((p) => p.key).filter((k) => k.startsWith(`studio/${w.slug}/`)),
    }),
  );
  const [studio, [media], [labels]] = await Promise.all([
    getCollection("studio"),
    getCollection("media"),
    getCollection("labels"),
  ]);
  const real = media?.data as { images: Image[] };
  const own = labels?.data as { media: Record<string, string[]> };
  return withCollections(
    {
      studio: [...studio, ...entriesOf(albums, (w) => w.slug)],
      media: { ...real, images: [...real.images, ...photos] },
      labels: { ...own, media: { ...own.media, subject: ["penguin", "aurora"] } },
    },
    load,
  );
};
