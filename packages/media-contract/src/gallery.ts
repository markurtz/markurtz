// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery as the gallery tool writes it to the private bucket (`gallery.json`), where its
 * files live there, and the part of it one link may see. Tags are never required: a photo with no
 * tag for a facet is simply not matched by that facet.
 *
 * @module
 */

/** One part of the day: a heading on the timeline and a stop on the "Jump to" line. */
export interface Part {
  readonly id: string;
  readonly title: string;
}

/** One upload: the gallery can grow, and each upload is a dated delivery. */
export interface Delivery {
  readonly id: string;
  /** The day it was added, YYYY-MM-DD. */
  readonly date: string;
}

/** One photo. */
export interface Photo {
  /** Its id, which names its files in the bucket. */
  readonly id: string;
  /** When it was taken, as local wall time: YYYY-MM-DDTHH:MM:SS. */
  readonly taken: string;
  /** Pixel size of the original. */
  readonly w: number;
  readonly h: number;
  /** The part of the day it belongs to. */
  readonly part: string;
  /** The delivery that added it. */
  readonly delivery: string;
  /** The original's file name, for its download. */
  readonly file: string;
  /** A sha256 of the original's pixels, which the media command matches photos by. */
  readonly fp?: string;
  readonly who?: readonly string[];
  readonly where?: string;
  readonly kind?: string;
}

/** A whole gallery, in capture order. */
export interface Gallery {
  readonly id: string;
  readonly title: string;
  readonly place?: string;
  /** The day of the shoot, YYYY-MM-DD. */
  readonly date: string;
  /** The photo shown on the gallery's card and as the share preview when a share has none of its own. */
  readonly cover: string;
  readonly parts: readonly Part[];
  readonly deliveries: readonly Delivery[];
  readonly photos: readonly Photo[];
}

/** What a photo id may look like: also a file name in the bucket. */
export const PHOTO_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The sizes the gallery tool makes of each photo, and the original. */
export const SIZES = {
  /** Grid tiles. */
  thumb: { ext: "webp", type: "image/webp" },
  /** The viewer. */
  web: { ext: "webp", type: "image/webp" },
  /** The small fixed crop a chat app shows when a share link is pasted. */
  crop: { ext: "jpg", type: "image/jpeg" },
} as const;
export type Size = keyof typeof SIZES;

/** Bucket keys, all under one folder per gallery. */
export const keys = {
  gallery: (g: string): string => `galleries/${g}/gallery.json`,
  size: (g: string, size: Size, photo: string): string =>
    `galleries/${g}/${size}/${photo}.${SIZES[size].ext}`,
  original: (g: string, photo: string): string => `galleries/${g}/original/${photo}`,
  zip: (g: string): string => `galleries/${g}/all.zip`,
};

/**
 * The gallery as a link sees it: every photo, or only a share's fixed set, with the parts and
 * deliveries left that still have photos in it. The cover moves to the first photo in view when
 * the set leaves it out.
 */
export const viewOf = (gallery: Gallery, set?: readonly string[]): Gallery => {
  if (set === undefined) return gallery;
  const keep = new Set(set);
  const photos = gallery.photos.filter((p) => keep.has(p.id));
  const parts = new Set(photos.map((p) => p.part));
  const deliveries = new Set(photos.map((p) => p.delivery));
  return {
    ...gallery,
    cover: keep.has(gallery.cover) ? gallery.cover : (photos[0]?.id ?? gallery.cover),
    parts: gallery.parts.filter((p) => parts.has(p.id)),
    deliveries: gallery.deliveries.filter((d) => deliveries.has(d.id)),
    photos,
  };
};
