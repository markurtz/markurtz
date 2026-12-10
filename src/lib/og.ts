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
import { DEPLOY_BUILD, MEDIA_BASE } from "./config";
import { content, imageByKey } from "./content";
import { ogImageKey } from "./layout";
import { filmFile, imageFile, posterFile, versionOf } from "./media-files";
import { routes } from "./routes";

/** Preview size. */
export const OG = { width: 1200, height: 630 } as const;

/** Every preview image some page uses, by key (a photo key, or `<film>-poster`). */
export const ogKeys = (): string[] =>
  [...new Set(routes.map((r) => ogImageKey(r)).filter(Boolean))].toSorted();

/** Whether a preview key is a placeholder photo or a placeholder film's poster. */
const isPlaceholder = (key: string): boolean =>
  key.endsWith("-poster")
    ? filmOfPoster(key).placeholder === true
    : imageByKey(key).placeholder === true;

/** The film a `<film key>-poster` preview key belongs to. */
const filmOfPoster = (key: string): (typeof content.media.films)[number] => {
  const film = content.media.films.find((f) => `${f.key}-poster` === key);
  if (!film) throw new Error(`No film for the preview ${key} in content/media.yaml`);
  return film;
};

/**
 * Where a preview's source is: a file in src/assets (the placeholder, or a photo kept in the
 * repo), or a file on the media host.
 */
export const ogSource = (key: string): { readonly file: string } | { readonly url: string } => {
  if (isPlaceholder(key)) return { file: PLACEHOLDER_FILE };
  const local = key.endsWith("-poster") ? undefined : localPhotoFile(key);
  if (local) return { file: local };
  const name = key.endsWith("-poster")
    ? posterFile(filmOfPoster(key).key, versionOf(filmOfPoster(key)))
    : imageFile(key, versionOf(imageByKey(key)), Math.max(...imageByKey(key).widths));
  return { url: `${MEDIA_BASE}${name}` };
};

/**
 * How a build treats the media host (media plan N-024, test pass N-051). Only the deploy build
 * reads real files from it to crop their previews, and it fails on any that's missing. Every other
 * build (pull requests, /dev/, local and test builds) never calls the host: its previews of real
 * photos show the placeholder, so it stays fast and offline. Pages point at the real photos either
 * way.
 */
export interface MissingRule {
  /** The deploy build: read real files from the media host, and fail on any that's missing. */
  readonly strict: boolean;
  readonly fetcher?: typeof fetch;
  readonly warn?: (message: string) => void;
}

const DEFAULT_RULE: MissingRule = { strict: DEPLOY_BUILD };

/** Stops the deploy build on a missing file. */
const deployFails = (message: string): never => {
  throw new Error(`${message} (the deploy build needs every real file on the media host)`);
};

/** Fails or warns about one missing file, by the rule. */
const missing = (rule: MissingRule, message: string): void => {
  if (rule.strict) deployFails(message);
  (rule.warn ?? console.warn)(`${message}: showing the placeholder`);
};

/** The placeholder, for every build but the deploy build. */
const placeholder = (): Promise<Buffer> => readFile(join(process.cwd(), PLACEHOLDER_FILE));

/**
 * Reads a preview's source (builds run at the repo root). A file on the media host is read only by
 * the deploy build; any other build uses the placeholder without asking the host.
 */
export const loadSource = async (
  source: ReturnType<typeof ogSource>,
  rule: MissingRule = DEFAULT_RULE,
): Promise<Buffer> => {
  if ("file" in source) return readFile(join(process.cwd(), source.file));
  if (!rule.strict) return placeholder();
  if (!/^https?:\/\//.test(source.url))
    deployFails(`${source.url} is on the media host, and PUBLIC_MEDIA_BASE is not set`);
  const res = await (rule.fetcher ?? fetch)(source.url).catch(() => undefined);
  if (!res?.ok)
    return deployFails(
      `${source.url} is missing from the media host (${res?.status ?? "no answer"})`,
    );
  return Buffer.from(await res.arrayBuffer());
};

/** Every real file a page points at on the media host: each photo size, each film and poster. */
export const remoteMediaFiles = (): string[] => [
  ...content.media.images.flatMap((i) =>
    i.placeholder || localPhotoFile(i.key)
      ? []
      : i.widths.map((w) => imageFile(i.key, versionOf(i), w)),
  ),
  ...content.media.films.flatMap((f) =>
    f.placeholder ? [] : [filmFile(f.key, versionOf(f)), posterFile(f.key, versionOf(f))],
  ),
];

/**
 * Checks that every real file is on the media host, with one HEAD request each. The deploy build
 * runs it before it makes any preview, and fails on the first build that would ship a broken photo.
 */
export const checkMedia = async (
  rule: MissingRule = DEFAULT_RULE,
  files: readonly string[] = remoteMediaFiles(),
  base: string = MEDIA_BASE,
): Promise<string[]> => {
  if (!files.length) return [];
  if (!base) {
    missing(
      rule,
      `${files.length} real file(s) are listed in media.yaml, and PUBLIC_MEDIA_BASE is not set`,
    );
    return [...files];
  }
  const fetcher = rule.fetcher ?? fetch;
  const found = await Promise.all(
    files.map((file) =>
      fetcher(`${base}${file}`, { method: "HEAD" }).then(
        (res) => res.ok,
        () => false,
      ),
    ),
  );
  const absent = files.filter((_, i) => !found[i]);
  if (absent.length) missing(rule, `Missing from the media host: ${absent.join(", ")}`);
  return absent;
};

/** The preview JPEG for one key, cropped from the centre. */
export const ogImage = async (key: string, rule: MissingRule = DEFAULT_RULE): Promise<Buffer> =>
  sharp(await loadSource(ogSource(key), rule))
    .resize(OG.width, OG.height, { fit: "cover", position: "centre" })
    .jpeg({ quality: 82, progressive: true, mozjpeg: true })
    .toBuffer();
