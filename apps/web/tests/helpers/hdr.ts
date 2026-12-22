// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An HDR photo for page tests: a fixture album added to the repo's own, whose first photo was
// exported with HDR (its record says hdr: true) and whose second is SDR. The site's own photos are
// all SDR so far.
import { getCollection } from "./astro-content";
import { albumEntry, buildRecord, buildRecordFile } from "./builders";
import { withCollections } from "./content";

/** The fixture album, older than every album of the repo's, so it lists last. */
export const HDR_ALBUM = { slug: "hdr-album", title: "HDR album" } as const;

/** Its HDR photo and its SDR photo, by key. */
export const HDR_KEY = "studio/albums/hdr-album/01";
export const SDR_KEY = "studio/albums/hdr-album/02";

/**
 * Imports a module fresh over the repo's content with the fixture album added.
 *
 * @param load Imports the module, such as `() => import("./pages")`.
 */
export const withHdrPhoto = async <T>(load: () => Promise<T>): Promise<T> => {
  const record = {
    id: `studio/albums/${HDR_ALBUM.slug}`,
    data: buildRecord({
      files: [
        buildRecordFile({ n: 1, alt: "An HDR fixture photo.", hdr: true }),
        buildRecordFile({ n: 2, alt: "An SDR fixture photo.", fingerprint: "4567cdef".repeat(8) }),
      ],
    }),
  };
  const [studio, media] = await Promise.all([getCollection("studio"), getCollection("media")]);
  return withCollections(
    {
      studio: [
        ...studio,
        albumEntry(HDR_ALBUM.slug, { title: HDR_ALBUM.title, date: "1990-01-01" }),
      ],
      media: [...media, record],
    },
    load,
  );
};
