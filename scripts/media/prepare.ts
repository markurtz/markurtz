// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Prepares a folder of exported photos for the site (N-129): each one is turned upright, stripped
 * of every bit of metadata (location included), written as WebP at 800, 1600 and 2400 pixels wide
 * (never wider than the original), stored through a storage driver, and recorded in
 * `content/media.yaml` with its size.
 *
 * @module
 */

import { readFile, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import sharp from "sharp";
import { isMap, isSeq, parseDocument, type Document } from "yaml";
import type { Storage } from "./storage.ts";

/** The widths written for each photo. */
export const WIDTHS = [800, 1600, 2400] as const;

/** The file types read from an export folder. */
const PHOTO = /\.(jpe?g|png|tiff?|webp|avif|heic)$/i;

/** One prepared photo, as media.yaml records it. */
export interface Prepared {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly widths: number[];
}

/** A key from a prefix and a position, such as `iceland-3`. */
export const keyFor = (prefix: string, n: number): string =>
  `${prefix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}-${n}`;

/**
 * The widths to write for a photo: each standard width up to the original's, and the original's
 * own width when it is narrower than the smallest.
 */
export const widthsFor = (original: number): number[] => {
  const fit = WIDTHS.filter((w) => w <= original);
  return fit.length ? [...fit] : [original];
};

/**
 * Encodes one photo at every width. Sharp writes no metadata unless asked, so EXIF, GPS, XMP and
 * IPTC are all dropped; `rotate()` applies the EXIF orientation first.
 */
export const encode = async (
  input: Uint8Array,
): Promise<{ width: number; height: number; files: Map<number, Buffer> }> => {
  const upright = await sharp(input).rotate().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const widths = widthsFor(width);
  const bodies = await Promise.all(
    widths.map((w) =>
      sharp(upright.data)
        .resize({ width: w, withoutEnlargement: true })
        .webp({ quality: 82, effort: 5 })
        .toBuffer(),
    ),
  );
  return { width, height, files: new Map(widths.map((w, i) => [w, bodies[i] as Buffer])) };
};

/** Prepares every photo in a folder, in name order, and stores each width. */
export const prepareFolder = async (
  dir: string,
  prefix: string,
  storage: Storage,
  start = 1,
): Promise<Prepared[]> => {
  const names = (await readdir(dir))
    .filter((n) => PHOTO.test(extname(n)) || PHOTO.test(n))
    .toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }));
  // One photo at a time, so a large folder never holds every photo's encodings at once.
  const one = async (i: number, name: string): Promise<Prepared> => {
    const key = keyFor(prefix, start + i);
    const { width, height, files } = await encode(await readFile(join(dir, name)));
    await Promise.all(
      [...files].map(([w, body]) => storage.put(`${key}-${w}.webp`, body, "image/webp")),
    );
    return { key, width, height, widths: [...files.keys()] };
  };
  return names.reduce<Promise<Prepared[]>>(
    async (done, name, i) => [...(await done), await one(i, name)],
    Promise.resolve([]),
  );
};

/**
 * Records prepared photos in media.yaml's text, keeping its comments: an existing key is
 * updated in place and marked as no longer a stand-in, a new one is added at the end.
 */
export const record = (mediaYaml: string, photos: readonly Prepared[]): string => {
  const doc: Document = parseDocument(mediaYaml);
  const images = doc.get("images");
  if (!isSeq(images)) throw new Error("content/media.yaml has no images list");
  for (const p of photos) {
    const existing = images.items.find((item) => isMap(item) && item.get("key") === p.key);
    const fields = {
      key: p.key,
      width: p.width,
      height: p.height,
      widths: p.widths,
      standin: false,
    };
    if (isMap(existing)) {
      for (const [k, v] of Object.entries(fields)) existing.set(k, doc.createNode(v));
      existing.delete("credit");
    } else images.add(doc.createNode(fields));
  }
  return doc.toString({ lineWidth: 0 });
};
