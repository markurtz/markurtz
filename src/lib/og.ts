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
import { MEDIA_BASE } from "./config";
import { content, imageByKey } from "./content";
import { pageContext } from "./html";
import { ogImageKey } from "./layout";
import { routes } from "./pages/routes";

/** Preview size. */
export const OG = { width: 1200, height: 630 } as const;

/** Every preview image some page uses, by key (a photo key, or `<film>-poster`). */
export const ogKeys = (): string[] =>
  [
    ...new Set(routes.map((r) => ogImageKey(r.build(pageContext(r.path)))).filter(Boolean)),
  ].toSorted();

/** The placeholder's file name in public/media. */
const PLACEHOLDER_FILE = "placeholder.svg";

/** Whether a preview key is a placeholder photo or a placeholder film's poster. */
const isPlaceholder = (key: string): boolean =>
  key.endsWith("-poster")
    ? content.media.films.some((f) => `${f.key}-poster` === key && f.placeholder)
    : imageByKey(key).placeholder === true;

/** The source file's name for a preview key. */
export const ogSource = (key: string): string => {
  if (isPlaceholder(key)) return PLACEHOLDER_FILE;
  return key.endsWith("-poster")
    ? `${key}.jpg`
    : `${key}-${Math.max(...imageByKey(key).widths)}.webp`;
};

/** Reads a photo or poster from public/media (builds run at the repo root), or from the media host when one is set. */
const load = async (file: string): Promise<Buffer> => {
  if (!MEDIA_BASE || file === PLACEHOLDER_FILE)
    return readFile(join(process.cwd(), "public/media", file));
  const res = await fetch(`${MEDIA_BASE}${file}`);
  if (!res.ok) throw new Error(`Could not fetch ${MEDIA_BASE}${file}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

/** The preview JPEG for one key, cropped from the centre. */
export const ogImage = async (key: string): Promise<Buffer> =>
  sharp(await load(ogSource(key)))
    .resize(OG.width, OG.height, { fit: "cover", position: "centre" })
    .jpeg({ quality: 82, progressive: true, mozjpeg: true })
    .toBuffer();
