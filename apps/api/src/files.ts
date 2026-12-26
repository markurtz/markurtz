// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The files the client Worker sends from the private bucket: how one is read, answered, kept by
 * a browser and sent in pieces, and which file each size of a photo is. Nothing here checks a
 * link: the routes do that first (src/index.ts), and answer the one refusal when no file comes
 * back.
 *
 * @module
 */

import {
  filmCopyOf,
  DOWNLOADS,
  downloadKey,
  downloadName,
  downloadsOf,
  HDR_SIZE,
  HDR_THUMB_SIZE,
  keys,
  SIZES,
  type Gallery,
} from "@markurtz/media-contract/gallery";
import type { Ctx } from "./index.ts";
import { byteRange } from "./range.ts";

/**
 * Thumbnails, web copies and films: a browser keeps them but asks each time whether they changed,
 * so a revoked link stops at once and an unchanged photo costs a 304. Private: no shared cache
 * ever stores one.
 */
export const REVALIDATE = "private, no-cache";
/** Everything else, originals, zips and share previews included: never kept anywhere. */
export const NO_STORE = "private, no-store";

/**
 * A file from the bucket: its whole body, or for a HEAD request only what it is, so a page asking
 * whether a zip exists never opens a stream of gigabytes it then leaves unread.
 */
export const read = (
  c: Ctx,
  key: string,
  options?: R2GetOptions,
): Promise<R2Object | R2ObjectBody | null> =>
  c.req.method === "HEAD" ? c.env.PHOTOS.head(key) : c.env.PHOTOS.get(key, options);

/** An answer with a file, sized, so a download shows how much is left. */
export const object = (
  file: R2Object | R2ObjectBody,
  type: string,
  cache: string,
  extra: Record<string, string> = {},
  status = 200,
): Response =>
  new Response("body" in file ? file.body : null, {
    status,
    headers: {
      "content-type": type,
      "content-length": String(file.size),
      "cache-control": cache,
      etag: file.httpEtag,
      ...extra,
    },
  });

/** The one etag a request's If-None-Match names, without its quotes; none for a list or `*`. */
const askedEtag = (c: Ctx): string | undefined =>
  c.req.header("if-none-match")?.match(/^\s*(?:W\/)?"([^"]+)"\s*$/)?.[1];

/**
 * A thumbnail, web copy or whole film, or a 304 when the browser's copy is still this one: R2
 * sends no body when the file's etag is the one the request names.
 *
 * @param extra Headers the file's answer carries beside its own.
 */
export const copy = async (
  c: Ctx,
  key: string,
  type: string,
  extra: Record<string, string> = {},
): Promise<Response | undefined> => {
  const etag = askedEtag(c);
  const file = await read(
    c,
    key,
    etag === undefined ? undefined : { onlyIf: { etagDoesNotMatch: etag } },
  );
  if (!file) return undefined;
  // A HEAD reads no body, so its etag is checked here; R2 answers a GET's itself.
  if (c.req.method === "HEAD" ? file.etag === etag : !("body" in file))
    return new Response(null, {
      status: 304,
      headers: { etag: file.httpEtag, "cache-control": REVALIDATE },
    });
  return object(file, type, REVALIDATE, extra);
};

/** What every film answer says beside the file: a player may ask for it in pieces. */
const SEEKS = { "accept-ranges": "bytes" } as const;

/**
 * A film copy, whole or the byte range the player asked for (206, with its Content-Range). The
 * range is read here (src/range.ts): a range past the end is a 416 that says the size, and one
 * that can't be read, or comes with an If-Range for another copy, is no range at all. A request
 * for the whole film is one read, and a 304 when the browser's copy is still this one.
 */
export const film = async (c: Ctx, key: string): Promise<Response | undefined> => {
  const wanted = c.req.header("range");
  if (wanted === undefined) return copy(c, key, "video/mp4", SEEKS);
  // A range is read against the file's size, so the file is described first.
  const info = await c.env.PHOTOS.head(key);
  if (!info) return undefined;
  // An If-Range that isn't this copy's etag means the player holds part of another copy: it gets
  // the whole file, never a piece of this one spliced onto that.
  const ifRange = c.req.header("if-range")?.trim();
  const range = byteRange(
    ifRange === undefined || ifRange === info.httpEtag ? wanted : undefined,
    info.size,
  );
  if (range === null) return c.body(null, 416, { "content-range": `bytes */${info.size}` });
  if (c.req.method === "HEAD" && !range) return object(info, "video/mp4", REVALIDATE, SEEKS);
  const whole = async (): Promise<Response | undefined> => {
    const file = await c.env.PHOTOS.get(key);
    return file ? object(file, "video/mp4", REVALIDATE, SEEKS) : undefined;
  };
  if (!range) return whole();
  // Only a piece of the copy just described: one replaced since then is sent whole instead, never
  // a piece of the new file under the old one's size.
  const file =
    c.req.method === "HEAD"
      ? info
      : await c.env.PHOTOS.get(key, {
          range: { offset: range.start, length: range.end - range.start + 1 },
          onlyIf: { etagMatches: info.etag },
        });
  if (!file) return undefined;
  if (c.req.method !== "HEAD" && !("body" in file)) return whole();
  return object(
    file,
    "video/mp4",
    REVALIDATE,
    {
      ...SEEKS,
      "content-length": String(range.end - range.start + 1),
      "content-range": `bytes ${range.start}-${range.end}/${info.size}`,
    },
    206,
  );
};

/**
 * A Content-Disposition header that downloads under this name: in full for every current browser
 * (RFC 5987), with a plain ASCII one beside it for the rest.
 */
export const attachment = (name: string): string => {
  const full = encodeURIComponent(name).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${full}`;
};

type Photo = Gallery["photos"][number];

/** A photo's own file, as it was sent: only a link that may download gets it. */
const original = async (c: Ctx, gallery: string, entry: Photo): Promise<Response | undefined> => {
  const body = await read(c, keys.original(gallery, entry.id));
  if (!body) return undefined;
  return object(body, body.httpMetadata?.contentType ?? "application/octet-stream", NO_STORE, {
    "content-disposition": attachment(entry.file),
  });
};

/** One of a photo's downloads: the small and full-size JPEGs, and its print file when it has one. */
const download = async (
  c: Ctx,
  gallery: string,
  entry: Photo,
  size: (typeof DOWNLOADS)[number],
): Promise<Response | undefined> => {
  if (!downloadsOf(entry).includes(size)) return undefined;
  const body = await read(c, downloadKey(gallery, entry.id, size));
  // A gallery sent before photos had downloads has its originals only, until its next run.
  const whole = !body && size === "screen";
  const file = body ?? (whole ? await read(c, keys.original(gallery, entry.id)) : null);
  if (!file) return undefined;
  const type = whole
    ? (file.httpMetadata?.contentType ?? "application/octet-stream")
    : size === "print"
      ? "image/tiff"
      : "image/jpeg";
  return object(file, type, NO_STORE, {
    "content-disposition": attachment(whole ? entry.file : downloadName(entry, size)),
  });
};

/** An HDR photo's HDR viewer and grid copies, which only an HDR photo has. */
const hdr = async (
  c: Ctx,
  gallery: string,
  entry: Photo,
  size: typeof HDR_SIZE | typeof HDR_THUMB_SIZE,
): Promise<Response | undefined> => {
  if (!entry.hdr) return undefined;
  const key = size === HDR_SIZE ? keys.hdr : keys.hdrThumb;
  const made = await copy(c, key(gallery, entry.id), "image/jpeg");
  // A photo sent before grid copies had HDR has its plain one until its next Sync: a picture
  // whose source fails shows nothing, so the grid gets that instead.
  if (made || size !== HDR_THUMB_SIZE) return made;
  return copy(c, keys.size(gallery, "thumb", entry.id), SIZES.thumb.type);
};

/**
 * The file one size of a photo names, or nothing when this link gets none: its original or a
 * download (only with the right to download), a film copy, an HDR copy, or its thumbnail or web
 * copy.
 *
 * @param gallery The gallery the photo is in.
 * @param entry The photo, as the link sees it.
 * @param size The last part of the address: a size, a download or a film copy.
 * @param mayDownload Whether the link may download.
 */
export const photoFile = async (
  c: Ctx,
  gallery: string,
  entry: Photo,
  size: string,
  mayDownload: boolean,
): Promise<Response | undefined> => {
  if (size === "original") return mayDownload ? original(c, gallery, entry) : undefined;
  const asked = DOWNLOADS.find((d) => d === size);
  if (asked !== undefined) return mayDownload ? download(c, gallery, entry, asked) : undefined;
  const filmCopy = filmCopyOf(entry, size);
  // A player asks for a film in pieces, so it can start at once and seek.
  if (filmCopy !== undefined) return film(c, keys.film(gallery, entry.id, filmCopy));
  if (size === HDR_SIZE || size === HDR_THUMB_SIZE) return hdr(c, gallery, entry, size);
  if (size !== "thumb" && size !== "web") return undefined;
  return copy(c, keys.size(gallery, size, entry.id), SIZES[size].type);
};
