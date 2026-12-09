// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Link-preview images (N-145): a page about one photo or film shows that photo, or the film's
 * poster, cropped to 1200×630 JPEG, which Slack, iMessage, X and LinkedIn all read.
 *
 * @module
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { localPhotoFile, PLACEHOLDER_FILE } from "./assets";
import { MEDIA_BASE } from "./config";
import { content, imageByKey } from "./content";
import { ogImageKey } from "./layout";
import { routes } from "./routes";

/** Preview size. */
export const OG = { width: 1200, height: 630 } as const;

/** Every preview image some page uses, by key (a photo key, or `<film>-poster`). */
export const ogKeys = (): string[] =>
  [...new Set(routes.map((r) => ogImageKey(r)).filter(Boolean))].toSorted();

/** Whether a preview key is a placeholder photo or a placeholder film's poster. */
const isPlaceholder = (key: string): boolean =>
  key.endsWith("-poster")
    ? content.media.films.some((f) => `${f.key}-poster` === key && f.placeholder)
    : imageByKey(key).placeholder === true;

/**
 * Where a preview's source is: a file in src/assets (the placeholder, or a photo kept in the
 * repo), or a file on the media host.
 */
export const ogSource = (key: string): { readonly file: string } | { readonly url: string } => {
  if (isPlaceholder(key)) return { file: PLACEHOLDER_FILE };
  const local = key.endsWith("-poster") ? undefined : localPhotoFile(key);
  if (local) return { file: local };
  const name = key.endsWith("-poster")
    ? `${key}.jpg`
    : `${key}-${Math.max(...imageByKey(key).widths)}.webp`;
  return { url: `${MEDIA_BASE}${name}` };
};

/** Reads a preview's source (builds run at the repo root). */
const load = async (source: ReturnType<typeof ogSource>): Promise<Buffer> => {
  if ("file" in source) return readFile(join(process.cwd(), source.file));
  if (!MEDIA_BASE) throw new Error(`${source.url} is on the media host, and no host is set`);
  const res = await fetch(source.url);
  if (!res.ok) throw new Error(`Could not fetch ${source.url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

/** The preview JPEG for one key, cropped from the centre. */
export const ogImage = async (key: string): Promise<Buffer> =>
  sharp(await load(ogSource(key)))
    .resize(OG.width, OG.height, { fit: "cover", position: "centre" })
    .jpeg({ quality: 82, progressive: true, mozjpeg: true })
    .toBuffer();
