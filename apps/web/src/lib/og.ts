// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Link-preview images: a page about one photo or film shows that photo, or the film's
 * poster, cropped to 1200×630 JPEG, which Slack, iMessage, X and LinkedIn all read.
 *
 * @module
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { DEPLOY_BUILD, MEDIA_BASE } from "./config";
import { content, imageByKey } from "./content";
import { ogImageKey } from "./layout";
import { posterFilm } from "./html";
import { ALBUM_PLACEHOLDER_FILE, placeholderFile } from "./placeholders";
import {
  downloadFile,
  filmFile,
  hdrFile,
  imageFile,
  posterFile,
  versionOf,
} from "@markurtz/media-contract/files";
import { fileKey, shownFiles } from "@markurtz/media-contract/records";
import { routes } from "./routes";

/** Preview size. */
export const OG = { width: 1200, height: 630 } as const;

/** How many requests the media check has open at once, so a big media list can't flood the host. */
const CHECK_CONCURRENCY = 8;
/** How long one request to the media host may take before its file counts as missing. */
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Every preview image some page uses, by key (a photo key, or `<film>-poster`). Each is served at
 * its key with folders turned to dashes; keys are page paths and numbers, so no two flatten alike.
 */
export const ogKeys = (): string[] =>
  [...new Set(routes.map((r) => ogImageKey(r)).filter(Boolean))].toSorted();

/** Whether a preview key is a placeholder photo or a placeholder film's poster. */
const isPlaceholder = (key: string): boolean =>
  key.endsWith("-poster")
    ? filmOfPoster(key).placeholder === true
    : imageByKey(key).placeholder === true;

/** The film a `<film key>-poster` preview key belongs to. */
const filmOfPoster = (key: string): (typeof content.media.films)[number] => {
  const film = posterFilm(key);
  if (!film) throw new Error(`No film for the preview ${key} in any media record`);
  return film;
};

/**
 * The photo size a preview is cropped from: the smallest at least as wide as the preview, so the
 * deploy build downloads no more than it needs, else the largest.
 */
const previewWidth = (widths: readonly number[]): number =>
  widths.filter((w) => w >= OG.width).toSorted((a, b) => a - b)[0] ?? Math.max(...widths);

/**
 * Where a preview's source is: the placeholder's file in src/assets, or a file on the media host.
 */
export const ogSource = (key: string): { readonly file: string } | { readonly url: string } => {
  if (isPlaceholder(key)) return { file: placeholderFile(key) };
  const name = key.endsWith("-poster")
    ? posterFile(filmOfPoster(key).key, versionOf(filmOfPoster(key)))
    : imageFile(key, versionOf(imageByKey(key)), previewWidth(imageByKey(key).widths));
  return { url: `${MEDIA_BASE}${name}` };
};

/**
 * How a build treats the media host. Only the deploy build
 * reads real files from it to crop their previews, and it fails on any that's missing. Every other
 * build (pull requests, local and test builds) never calls the host: its previews of real
 * photos show the placeholder, so it stays fast and offline. Pages point at the real photos either
 * way.
 */
export interface MissingRule {
  /** The deploy build: read real files from the media host, and fail on any that's missing. */
  readonly strict: boolean;
  readonly fetcher?: typeof fetch;
  /** How long one request may take; the media host's default otherwise. */
  readonly timeoutMs?: number;
  readonly warn?: (message: string) => void;
}

const DEFAULT_RULE: MissingRule = { strict: DEPLOY_BUILD };

/** Stops the deploy build on a missing file. */
const deployFails = (message: string): never => {
  throw new Error(`${message} (this build needs every real file on the media host)`);
};

/** Fails or warns about one missing file, by the rule. */
const missing = (rule: MissingRule, message: string): void => {
  if (rule.strict) deployFails(message);
  (rule.warn ?? console.warn)(`${message}: showing the placeholder`);
};

/** The placeholder, for every build but the deploy build. */
const placeholder = (): Promise<Buffer> => readFile(join(process.cwd(), ALBUM_PLACEHOLDER_FILE));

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
  const res = await (rule.fetcher ?? fetch)(source.url, {
    signal: AbortSignal.timeout(rule.timeoutMs ?? REQUEST_TIMEOUT_MS),
  }).catch(() => undefined);
  if (!res?.ok)
    return deployFails(
      `${source.url} is missing from the media host (${res?.status ?? "no answer"})`,
    );
  return Buffer.from(await res.arrayBuffer());
};

/**
 * Every real file a page points at on the media host: each photo size (and an HDR photo's HDR
 * copies), each film copy and poster, and each live item's PDFs (with their covers' sizes) and
 * other downloads.
 */
export const remoteMediaFiles = (): string[] => [
  ...content.media.images.flatMap((i) =>
    i.placeholder
      ? []
      : i.widths.flatMap((w) => [
          imageFile(i.key, versionOf(i), w),
          // An HDR photo's HDR copy of each width, which HDR screens load in its large views.
          ...(i.hdr ? [hdrFile(i.key, versionOf(i), w)] : []),
        ]),
  ),
  ...content.media.films.flatMap((f) =>
    f.placeholder
      ? []
      : f.copies
          .map((c) => filmFile(f.key, versionOf(f), c))
          .concat(posterFile(f.key, versionOf(f))),
  ),
  ...[...content.records].flatMap(([path, r]) =>
    shownFiles(r).flatMap((f) => {
      if (f.kind !== "pdf" && f.kind !== "file") return [];
      const key = fileKey(path, f.n);
      return [downloadFile(key, f.version, f.name)].concat(
        (f.widths ?? []).map((w) => imageFile(key, f.version, w)),
      );
    }),
  ),
];

/**
 * Checks that every real file is on the media host, with one HEAD request each, a few at a time and
 * each with a time limit. The deploy build runs it before it makes any preview, and fails on the
 * first build that would ship a broken photo.
 */
export const checkMedia = async (
  rule: MissingRule = DEFAULT_RULE,
  files: readonly string[] = remoteMediaFiles(),
  base: string = MEDIA_BASE,
): Promise<string[]> => {
  if (!files.length) return [];
  // A host with no https:// in front can't be asked: every file would come back as missing from it.
  if (!/^https?:\/\//.test(base)) {
    missing(
      rule,
      base
        ? `${files.length} real file(s) are in the media records, and PUBLIC_MEDIA_BASE ("${base}") is not a web address`
        : `${files.length} real file(s) are in the media records, and PUBLIC_MEDIA_BASE is not set`,
    );
    return [...files];
  }
  const fetcher = rule.fetcher ?? fetch;
  const found: boolean[] = [];
  let next = 0;
  // Each worker takes the next file when its last one answers, until none are left.
  const worker = async (): Promise<void> => {
    const i = next++;
    if (i >= files.length) return;
    found[i] = await fetcher(`${base}${files[i] as string}`, {
      method: "HEAD",
      signal: AbortSignal.timeout(rule.timeoutMs ?? REQUEST_TIMEOUT_MS),
    }).then(
      (res) => res.ok,
      () => false,
    );
    return worker();
  };
  await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, files.length) }, worker));
  const absent = files.filter((_, i) => !found[i]);
  if (absent.length) missing(rule, `Missing from the media host: ${absent.join(", ")}`);
  return absent;
};

/** A source cropped to a preview JPEG. */
const encode = async (source: Buffer): Promise<Buffer> =>
  sharp(source)
    .resize(OG.width, OG.height, { fit: "cover", position: "center" })
    // Link previews are always sRGB, tagged so: chat apps and social sites show nothing wider.
    .withIccProfile("srgb")
    .jpeg({ quality: 82, progressive: true, mozjpeg: true })
    .toBuffer();

/** Previews made from a file in this repo, by file: every key that shows it shares one JPEG. */
const fromFile = new Map<string, Promise<Buffer>>();

/**
 * The preview JPEG for one key, cropped from the center. A preview made from a file in the repo
 * (the placeholder, which any build but the deploy build shows for every real photo) is encoded
 * once and shared.
 */
export const ogImage = async (key: string, rule: MissingRule = DEFAULT_RULE): Promise<Buffer> => {
  const source = ogSource(key);
  const file = "file" in source ? source.file : rule.strict ? undefined : placeholderFile(key);
  if (file === undefined) return encode(await loadSource(source, rule));
  const made = fromFile.get(file) ?? loadSource({ file }, rule).then(encode);
  fromFile.set(file, made);
  // A read that failed is not kept: the next key that shows the file reads it again.
  made.catch(() => fromFile.delete(file));
  return made;
};
