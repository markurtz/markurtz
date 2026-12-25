// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery as the gallery tool writes it to the private bucket (`gallery.json`), where its
 * files live there, and the part of it one link may see. Tags are never required: a photo with no
 * tag for a facet is simply not matched by that facet.
 *
 * @module
 */

import { FILM_COPIES } from "./files.ts";
import { GALLERY_ID } from "./token.ts";

/**
 * One part of the day, a top-level Scene keyword: a heading on the timeline and a stop on the
 * "Jump to" line.
 */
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

/** The film copies a gallery's film can have, by their short side in pixels: the site's own. */
export const GALLERY_FILM_COPIES = FILM_COPIES;
export type FilmCopy = (typeof GALLERY_FILM_COPIES)[number];

/** What a film adds to its entry: its copies and its length. Its sizes are made from its poster. */
export interface Film {
  /** Its H.264 copies: 1080, and 2160 for a 4K film. */
  readonly copies: readonly FilmCopy[];
  /** Its length, as m:ss. */
  readonly duration: string;
}

/** One photo, or one film (with `film`, its sizes made from its poster frame). */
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
  /** A sha256 of the original's pixels, which the media tools match photos by. */
  readonly fp?: string;
  /** Set for a film. */
  readonly film?: Film;
  /** Its Who, What and Scene keyword paths, such as `Smith family|Ana` (see records' tagLeaf). */
  readonly who?: readonly string[];
  readonly what?: readonly string[];
  readonly scene?: readonly string[];
  /** The town it was taken in. */
  readonly where?: string;
  /**
   * Exported with HDR: its grid and viewer sizes have HDR copies too, and its JPEG downloads keep
   * the gain map.
   */
  readonly hdr?: true;
  /**
   * Its Share download kept the gain map: set on an HDR photo whose Share file was made since
   * Share keeps it, so a sync makes the older ones again.
   */
  readonly shareHdr?: true;
  /** Its print file, a TIFF of its export: its name, for its download, and its size. */
  readonly print?: Print;
  /** Its files went up saying only what the site shows: no GPS or camera serial. */
  readonly clean?: true;
}

/** A photo's print file: the TIFF exported beside it, which downloads with its pixels as they are. */
export interface Print {
  readonly file: string;
  readonly bytes: number;
}

/** A town's pin, as latitude and longitude: where its center is, never where a photo was taken. */
export type Pin = readonly [lat: number, lon: number];

/** A town on a gallery's map: its pin, and its country so the map can tint it. */
export interface Town {
  readonly pin: Pin;
  readonly country?: string;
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
  /** Each town its photos name as `where`, with its pin, for its map. A town with no pin is left out. */
  readonly places?: Readonly<Record<string, Town>>;
  /**
   * Its page document (@markurtz/content's galleryPageSchema): its top, intro, sections and
   * blocks, its photos named by id. Left out, the page shows its parts of the day.
   */
  readonly page?: unknown;
}

/** What a photo id may look like: a name in the bucket, by the rule a gallery's id follows. */
export const PHOTO_ID = GALLERY_ID;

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

/** The share crop's size in pixels: what a share page tells a chat app its picture measures. */
export const CROP = { width: 600, height: 315 } as const;

/** Bucket keys, all under one folder per gallery. */
export const keys = {
  gallery: (g: string): string => `galleries/${g}/gallery.json`,
  size: (g: string, size: Size, photo: string): string =>
    `galleries/${g}/${size}/${photo}.${SIZES[size].ext}`,
  original: (g: string, photo: string): string => `galleries/${g}/original/${photo}`,
  /** A ready-made zip of the whole gallery: every photo's Share or Screen download, and each film. */
  zip: (g: string, z: Zip): string => `galleries/${g}/${z === "screen" ? "all" : "share"}.zip`,
  /** A photo's small download: a 2048-pixel sRGB JPEG, for sharing. */
  share: (g: string, photo: string): string => `galleries/${g}/share/${photo}.jpg`,
  /** A photo's full-size download: an sRGB JPEG, with its gain map when it is HDR. */
  screen: (g: string, photo: string): string => `galleries/${g}/screen/${photo}.jpg`,
  /** A photo's print file, the TIFF as it was exported, its pixels untouched. */
  print: (g: string, photo: string): string => `galleries/${g}/print/${photo}.tif`,
  /** An HDR photo's viewer size as a gain-map JPEG, which HDR screens get in the viewer. */
  hdr: (g: string, photo: string): string => `galleries/${g}/web-hdr/${photo}.jpg`,
  /** An HDR photo's grid size as a gain-map JPEG, which HDR screens get in the grid. */
  hdrThumb: (g: string, photo: string): string => `galleries/${g}/thumb-hdr/${photo}.jpg`,
  film: (g: string, photo: string, copy: FilmCopy): string =>
    `galleries/${g}/film/${photo}-${copy}p.mp4`,
};

/** A film copy's name in a link's address: `film-1080`, `film-2160`. */
export const filmSize = (copy: FilmCopy): string => `film-${copy}`;

/** The copy a `film-<n>` address names, when the entry has it. */
export const filmCopyOf = (photo: Photo, size: string): FilmCopy | undefined =>
  photo.film?.copies.find((c) => filmSize(c) === size);

/** The size a link asks for an HDR photo's HDR viewer copy by. */
export const HDR_SIZE = "web-hdr";

/** The size a link asks for an HDR photo's HDR grid copy by. */
export const HDR_THUMB_SIZE = "thumb-hdr";

/**
 * A photo's downloads, by the size a link asks for each: the small sRGB JPEG, the full-size one,
 * and the print file when it has one. A film downloads as its original.
 */
export const DOWNLOADS = ["share", "screen", "print"] as const;
export type Download = (typeof DOWNLOADS)[number];

/** The ready-made zips a gallery has, one per JPEG download: print files never go in a zip. */
export const ZIPS = ["share", "screen"] as const satisfies readonly Download[];
export type Zip = (typeof ZIPS)[number];

/** A zip's file name: the gallery's id, the Share one marked as its photos are. */
export const zipName = (g: string, z: Zip): string =>
  z === "share" ? `${g}-2048.zip` : `${g}.zip`;

/** The downloads a photo has: none for a film, the print file only when it has one. */
export const downloadsOf = (photo: Photo): Download[] =>
  photo.film ? [] : DOWNLOADS.filter((d) => d !== "print" || photo.print !== undefined);

/** A download's bucket key. */
export const downloadKey = (g: string, photo: string, d: Download): string => keys[d](g, photo);

/**
 * A download's file name: the full-size one by the export's name, the small one marked so.
 *
 * @throws For the print file of a photo that has none ({@link downloadsOf} lists what it has).
 */
export const downloadName = (photo: Photo, d: Download): string => {
  if (d === "print") {
    if (!photo.print) throw new Error(`photo ${photo.id} has no print file`);
    return photo.print.file;
  }
  // The name without its ending; a name that is all ending (`.hidden`) keeps itself.
  const stem = photo.file.replace(/(?!^)\.[^.]*$/, "");
  return d === "share" ? `${stem}-2048.jpg` : `${stem}.jpg`;
};

/**
 * Every file of one entry in the bucket: its sizes, its original, a film's copies, an HDR
 * photo's HDR grid and viewer copies and a photo's downloads.
 */
export const entryFiles = (g: string, photo: Photo): string[] => [
  keys.original(g, photo.id),
  ...(Object.keys(SIZES) as Size[]).map((s) => keys.size(g, s, photo.id)),
  ...(photo.film?.copies ?? []).map((c) => keys.film(g, photo.id, c)),
  ...(photo.hdr ? [keys.hdr(g, photo.id), keys.hdrThumb(g, photo.id)] : []),
  ...downloadsOf(photo).map((d) => downloadKey(g, photo.id, d)),
];

/** The pins of the towns some photos were taken in. */
const placesOf = (
  places: Readonly<Record<string, Town>>,
  photos: readonly Photo[],
): Record<string, Town> => {
  const towns = new Set(photos.flatMap((p) => (p.where ? [p.where] : [])));
  return Object.fromEntries(Object.entries(places).filter(([town]) => towns.has(town)));
};

/**
 * The gallery as a link sees it: every photo, or only a share's fixed set, with the parts,
 * deliveries and town pins left that still have photos in it. The cover moves to the first photo
 * in view when the set leaves it out. Its page document is left for @markurtz/content's
 * pageForPhotos to narrow.
 */
export const viewOf = (gallery: Gallery, set?: readonly string[]): Gallery => {
  if (set === undefined) return gallery;
  const keep = new Set(set);
  const photos = gallery.photos.filter((p) => keep.has(p.id));
  const parts = new Set(photos.map((p) => p.part));
  const deliveries = new Set(photos.map((p) => p.delivery));
  return {
    ...gallery,
    cover: photos.some((p) => p.id === gallery.cover)
      ? gallery.cover
      : (photos[0]?.id ?? gallery.cover),
    parts: gallery.parts.filter((p) => parts.has(p.id)),
    deliveries: gallery.deliveries.filter((d) => deliveries.has(d.id)),
    photos,
    ...(gallery.places && { places: placesOf(gallery.places, photos) }),
  };
};
