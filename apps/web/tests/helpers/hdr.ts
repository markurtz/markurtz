// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An HDR photo for page tests: a fixture album added to the repo's own, whose first photo was
// exported with HDR (its record says hdr: true) and whose second is SDR. The site's own photos are
// all SDR so far.
import { getCollection } from "./astro-content";
import { buildRecord, buildRecordFile, buildWork } from "./builders";
import { entriesOf, withCollections } from "./content";

/** The fixture album. */
export const HDR_ALBUM = buildWork({ slug: "hdr-album", title: "HDR album", order: 902 });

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
      studio: [...studio, ...entriesOf([HDR_ALBUM], (w) => w.slug)],
      media: [...media, record],
    },
    load,
  );
};
