// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The client Worker. Every request carries a token, which is checked for its signature, expiry,
 * rights and revocation before anything leaves the private bucket. Every refusal looks the same,
 * so nothing can be learned from the difference between a forged, expired, revoked or unknown link.
 *
 * Routes, all on the site's own domain:
 *
 * - `POST /clients/api/session`: the gallery page sends the token from its address (`#<token>`,
 *   or `/s/<token>`) once; the answer is the gallery as that link sees it, and a cookie scoped to
 *   that link's own paths, so photos load as plain images.
 * - `GET /clients/api/t/<id>/photo/<photo>/<thumb|web|thumb-hdr|web-hdr|original|share|screen|print>`
 *   (thumb-hdr and web-hdr only for an HDR photo; share, screen and print are a photo's downloads, print only
 *   when it has a print file) and `GET /clients/api/t/<id>/zip/<share|screen>`, a whole gallery's
 *   Share or Screen downloads in one zip.
 * - `GET|POST /clients/api/t/<id>/shares` and `DELETE /clients/api/t/<id>/shares/<share>`: the
 *   shares a client link has made.
 * - `GET /s/<token>`: the share page, with its preview tags, and `GET /s/<token>/preview.jpg`.
 *
 * @module
 */

import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import {
  filmCopyOf,
  DOWNLOADS,
  downloadKey,
  downloadName,
  downloadsOf,
  HDR_SIZE,
  HDR_THUMB_SIZE,
  keys,
  PHOTO_ID,
  SIZES,
  viewOf,
  ZIPS,
  zipName,
  type Gallery,
} from "@markurtz/media-contract/gallery";
import { readGalleryPage } from "@markurtz/content/checks";
import { pageForPhotos } from "@markurtz/content/gallery";
import type { GalleryPage } from "@markurtz/content/schema";
import {
  importSecret,
  LINK_ID,
  newLinkId,
  sharing,
  signToken,
  verifyToken,
  type Claims,
} from "@markurtz/media-contract/token";
import {
  deleteShare,
  liveRecord,
  listShares,
  LISTED_PHOTOS,
  noteOpened,
  putShare,
  SHARES_PER_DAY,
  SHARES_PER_HOUR,
  type ShareRecord,
} from "./links.ts";
import { describeShare, sharePage } from "./page.ts";
import { byteRange } from "./range.ts";

/** The Worker's bindings: wrangler.jsonc names them. */
export interface Env {
  /** The private bucket of client galleries. */
  readonly PHOTOS: R2Bucket;
  /** The revoked list and the share records. */
  readonly LINKS: KVNamespace;
  /** The secret tokens are signed with; set with `wrangler secret put`, never in a file. */
  readonly SIGNING_SECRET: string;
  /** The site's Worker, for the share page's HTML. */
  readonly SITE: Fetcher;
  /** Caps refused requests per address. */
  readonly LIMITER: RateLimit;
  /** Caps what one client link asks of KV in a minute: listings, shares made, shares deleted. */
  readonly LINK_LIMITER: RateLimit;
}

// The Workers runtime refuses a constant exported from this file: only the handler leaves it.
/** Where the API lives. */
const API = "/clients/api";
/** Where share pages live. */
const SHARE = "/s";
/** The cookie that carries one link's token to its own photo routes. */
const cookieName = (id: string): string => `l_${id}`;
/** How long the cookie lives when the link has no expiry, in seconds: the page renews it on every visit. */
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
/**
 * Whether the link cookie is marked Secure: always, except over plain http to this machine
 * itself, where WebKit drops a Secure cookie that Chromium and Firefox keep. On Cloudflare the
 * Worker only answers markurtz.com's names, so the cookie there is always Secure.
 */
const secureCookie = (url: string): boolean => {
  const { protocol, hostname } = new URL(url);
  return protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(hostname);
};
/**
 * Thumbnails, web copies and films: a browser keeps them but asks each time whether they changed,
 * so a revoked link stops at once and an unchanged photo costs a 304. Private: no shared cache
 * ever stores one.
 */
const REVALIDATE = "private, no-cache";
/** Everything else, originals, zips and share previews included: never kept anywhere. */
const NO_STORE = "private, no-store";
/** The site's HSTS, for the Worker's own answers. */
const HSTS = "max-age=31536000; includeSubDomains";
/** How long an isolate keeps a gallery.json it read, in ms. */
const GALLERY_TTL_MS = 60_000;
/** A minute and an hour, in seconds, for Retry-After. */
const MINUTE_S = 60;
const HOUR_S = 60 * MINUTE_S;
/** What a client sees after asking too much at once. */
const TOO_FAST = { error: "That's a lot at once. Try again in a minute." } as const;
/** What a client sees after making too many shares in an hour. */
const TOO_MANY = { error: "That's a lot of links at once. Try again in an hour." } as const;
/** What a client sees after making too many shares in a day. */
const TOO_MANY_TODAY = { error: "That's a lot of links for one day. Try again tomorrow." } as const;
/** The one answer to every refused request. */
const REFUSED = { error: "This link no longer works." } as const;
/** What a share token looks like: a signed claim, both halves base64url. */
const TOKEN = /^[\w-]+\.[\w-]+$/;

type Ctx = Context<{ Bindings: Env }>;

/**
 * gallery.json reads, kept briefly per isolate and bucket: a gallery page asks for hundreds of
 * photos at once.
 */
const galleries = new WeakMap<R2Bucket, Map<string, { at: number; gallery: Gallery }>>();

/**
 * A gallery with its page document checked: a page that fails its checks is left out, so the
 * portal shows the gallery by its parts of the day, and the problems go to the Worker's log.
 */
const withPage = (gallery: Gallery): Gallery => {
  if (gallery.page === undefined) return gallery;
  const read = readGalleryPage(gallery);
  if (read.page) return { ...gallery, page: read.page };
  console.warn(`galleries/${gallery.id}/gallery.json: its page is left out:`, read.issues);
  const { page: _, ...rest } = gallery;
  return rest;
};

const readGallery = async (env: Env, id: string): Promise<Gallery | null> => {
  let kept = galleries.get(env.PHOTOS);
  if (!kept) galleries.set(env.PHOTOS, (kept = new Map()));
  const hit = kept.get(id);
  if (hit && Date.now() - hit.at < GALLERY_TTL_MS) return hit.gallery;
  const object = await env.PHOTOS.get(keys.gallery(id));
  // A missing gallery isn't kept: its link works as soon as its upload lands.
  if (!object) {
    kept.delete(id);
    return null;
  }
  const gallery = withPage((await object.json()) as Gallery);
  kept.set(id, { at: Date.now(), gallery });
  return gallery;
};

/** The signing key, imported once per isolate and secret; a failed import is tried again. */
let signing: { secret: string; key: Promise<CryptoKey> } | undefined;
const signingKey = (env: Env): Promise<CryptoKey> => {
  if (signing?.secret !== env.SIGNING_SECRET) {
    const mine = { secret: env.SIGNING_SECRET, key: importSecret(env.SIGNING_SECRET) };
    mine.key.catch(() => {
      if (signing === mine) signing = undefined;
    });
    signing = mine;
  }
  return signing.key;
};

/** A live link: its claims, its share record when it is one, and the gallery as it sees it. */
interface Link {
  readonly claims: Claims;
  readonly record: ShareRecord | null;
  readonly gallery: Gallery;
  readonly view: Gallery;
}

/** Checks a token completely. Undefined for anything that is not a live link to an existing gallery. */
const check = async (env: Env, token: string | undefined): Promise<Link | undefined> => {
  if (!token) return undefined;
  const claims = await verifyToken(token, await signingKey(env));
  if (!claims) return undefined;
  const [{ live, record }, gallery] = await Promise.all([
    liveRecord(env.LINKS, claims),
    readGallery(env, claims.gallery),
  ]);
  if (!live || !gallery) return undefined;
  const set = viewOf(gallery, record?.photos ?? undefined);
  // A share's page says nothing about the photos it leaves out.
  const view =
    set.page && set !== gallery
      ? { ...set, page: pageForPhotos(set.page as GalleryPage, set.photos, gallery.photos) }
      : set;
  // A share whose every photo has since left the gallery shows nothing: it is dead, not empty.
  if (record?.photos && view.photos.length === 0) return undefined;
  return { claims, record, gallery, view };
};

/** May this link download? A share only when its client allowed it, and never more than its token says. */
const canDownload = (link: Link): boolean =>
  link.claims.download && (link.record?.download ?? true);

/** The same refusal for everything, after counting it against the caller's address. */
const refuse = async (c: Ctx): Promise<Response> => {
  const address = c.req.header("cf-connecting-ip") ?? "unknown";
  const { success } = await c.env.LIMITER.limit({ key: address });
  if (!success) c.header("retry-after", String(MINUTE_S));
  return c.json(REFUSED, success ? 403 : 429);
};

/** Too many at once, or too many in an hour or a day, with when to try again. */
const tooMany = (c: Ctx, body: { error: string }, after: number): Response => {
  c.header("retry-after", String(after));
  return c.json(body, 429);
};

const bearer = (c: Ctx): string | undefined =>
  c.req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1];

/** The link a `/t/<id>/` route is for, from its cookie or an Authorization header, if it is that link. */
const linkFor = async (c: Ctx): Promise<Link | undefined> => {
  const id = c.req.param("id");
  if (!id || !LINK_ID.test(id)) return undefined;
  const link = await check(c.env, bearer(c) ?? getCookie(c, cookieName(id)));
  return link?.claims.id === id ? link : undefined;
};

/** What the gallery page needs: the gallery as this link sees it, and what it may do. */
const sessionBody = (link: Link) => ({
  link: {
    id: link.claims.id,
    kind: link.claims.kind,
    download: canDownload(link),
    shareOne: sharing(link.claims).one,
    shareSets: sharing(link.claims).sets,
    whole: link.record?.photos == null,
  },
  gallery: link.view,
  base: `${API}/t/${link.claims.id}/`,
});

/**
 * A file from the bucket: its whole body, or for a HEAD request only what it is, so a page asking
 * whether a zip exists never opens a stream of gigabytes it then leaves unread.
 */
const read = (
  c: Ctx,
  key: string,
  options?: R2GetOptions,
): Promise<R2Object | R2ObjectBody | null> =>
  c.req.method === "HEAD" ? c.env.PHOTOS.head(key) : c.env.PHOTOS.get(key, options);

/** An answer with a file, sized, so a download shows how much is left. */
const object = (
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
 * A thumbnail or web copy, or a 304 when the browser's copy is still this one: R2 sends no body
 * when the file's etag is the one the request names.
 */
const copy = async (c: Ctx, key: string, type: string): Promise<Response | undefined> => {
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
  return object(file, type, REVALIDATE);
};

/**
 * A film copy, whole or the byte range the player asked for (206, with its Content-Range). The
 * range is read here (src/range.ts): a range past the end is a 416 that says the size, and one
 * that can't be read, or comes with an If-Range for another copy, is no range at all.
 */
const film = async (c: Ctx, key: string): Promise<Response | undefined> => {
  const info = await c.env.PHOTOS.head(key);
  if (!info) return undefined;
  // An If-Range that isn't this copy's etag means the player holds part of another copy: it gets
  // the whole file, never a piece of this one spliced onto that.
  const ifRange = c.req.header("if-range");
  const asked =
    ifRange === undefined || ifRange === info.httpEtag ? c.req.header("range") : undefined;
  const range = byteRange(asked, info.size);
  if (range === null) return c.body(null, 416, { "content-range": `bytes */${info.size}` });
  const file =
    c.req.method === "HEAD"
      ? info
      : await c.env.PHOTOS.get(
          key,
          range && { range: { offset: range.start, length: range.end - range.start + 1 } },
        );
  if (!file) return undefined;
  if (!range) return object(file, "video/mp4", REVALIDATE, { "accept-ranges": "bytes" });
  return object(
    file,
    "video/mp4",
    REVALIDATE,
    {
      "accept-ranges": "bytes",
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
const attachment = (name: string): string => {
  const full = encodeURIComponent(name).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${full}`;
};

/** A share's claims. A share never outlives the client link it came from. */
const shareClaims = (parent: Claims, id: string, download: boolean): Claims => ({
  id,
  gallery: parent.gallery,
  kind: "share",
  download,
  parent: parent.id,
  ...(parent.expires === undefined ? {} : { expires: parent.expires }),
});

/** Whether a client link may ask KV for one more thing of this kind this minute. */
const inBurst = async (c: Ctx, link: Link, kind: "list" | "shares" | "revoke"): Promise<boolean> =>
  (await c.env.LINK_LIMITER.limit({ key: `${kind}:${link.claims.id}` })).success;

/**
 * Why a client link may not make one more share now, as the answer to send; none when it may.
 * The listing settles the hour's and day's counts but lags writes by up to a minute, so the rate
 * limiter holds back a burst meanwhile.
 */
const shareRefusal = async (c: Ctx, link: Link): Promise<Response | undefined> => {
  if (!(await inBurst(c, link, "shares"))) return tooMany(c, TOO_FAST, MINUTE_S);
  const { recent, today } = await listShares(c.env.LINKS, link.claims.id);
  if (today >= SHARES_PER_DAY) return tooMany(c, TOO_MANY_TODAY, 24 * HOUR_S);
  if (recent >= SHARES_PER_HOUR) return tooMany(c, TOO_MANY, HOUR_S);
  return undefined;
};

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  await next();
  c.header("referrer-policy", "no-referrer");
  c.header("x-robots-tag", "noindex, nofollow, noarchive, noimageindex");
  c.header("x-content-type-options", "nosniff");
  if (new URL(c.req.url).protocol === "https:") c.header("strict-transport-security", HSTS);
  // The share page brings the site's own policy; everything else here is data, never a page.
  if (!c.res.headers.get("content-type")?.startsWith("text/html"))
    c.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  if (!c.res.headers.has("cache-control")) c.header("cache-control", NO_STORE);
});

// Nothing about a failure leaves: no stack, no address. The page says what to do itself.
app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "Something went wrong." }, 500);
});

app.post(`${API}/session`, async (c) => {
  const token = bearer(c);
  const link = await check(c.env, token);
  if (!link || !token) return refuse(c);
  const remaining =
    link.claims.expires === undefined
      ? COOKIE_MAX_AGE
      : link.claims.expires - Math.floor(Date.now() / 1000);
  setCookie(c, cookieName(link.claims.id), token, {
    path: `${API}/t/${link.claims.id}/`,
    httpOnly: true,
    secure: secureCookie(c.req.url),
    sameSite: "Strict",
    maxAge: Math.max(0, Math.min(remaining, COOKIE_MAX_AGE)),
  });
  // The day a client link was last opened, for Mark's list of links; a failed note never stops it.
  if (link.claims.kind === "client")
    await noteOpened(c.env.LINKS, link.claims.id, new Date().toISOString().slice(0, 10)).catch(
      () => undefined,
    );
  return c.json(sessionBody(link));
});

app.get(`${API}/t/:id/photo/:photo/:size`, async (c) => {
  const link = await linkFor(c);
  const { photo, size } = c.req.param();
  if (!link || !PHOTO_ID.test(photo)) return refuse(c);
  const entry = link.view.photos.find((p) => p.id === photo);
  if (!entry) return refuse(c);
  if (size === "original") {
    if (!canDownload(link)) return refuse(c);
    const body = await read(c, keys.original(link.claims.gallery, photo));
    if (!body) return refuse(c);
    return object(body, body.httpMetadata?.contentType ?? "application/octet-stream", NO_STORE, {
      "content-disposition": attachment(entry.file),
    });
  }
  // A photo's downloads: the small and full-size JPEGs, and its print file when it has one.
  const download = DOWNLOADS.find((d) => d === size);
  if (download !== undefined) {
    if (!canDownload(link) || !downloadsOf(entry).includes(download)) return refuse(c);
    const body = await read(c, downloadKey(link.claims.gallery, photo, download));
    // A gallery sent before photos had downloads has its originals only, until its next run.
    const original = !body && download === "screen";
    const file =
      body ?? (original ? await read(c, keys.original(link.claims.gallery, photo)) : null);
    if (!file) return refuse(c);
    const type = original
      ? (file.httpMetadata?.contentType ?? "application/octet-stream")
      : download === "print"
        ? "image/tiff"
        : "image/jpeg";
    return object(file, type, NO_STORE, {
      "content-disposition": attachment(original ? entry.file : downloadName(entry, download)),
    });
  }
  const filmCopy = filmCopyOf(entry, size);
  // A player asks for a film in pieces, so it can start at once and seek.
  if (filmCopy !== undefined)
    return (await film(c, keys.film(link.claims.gallery, photo, filmCopy))) ?? refuse(c);
  // An HDR photo's HDR viewer and grid copies, which only an HDR photo has.
  if (size === HDR_SIZE || size === HDR_THUMB_SIZE) {
    if (!entry.hdr) return refuse(c);
    const key = size === HDR_SIZE ? keys.hdr : keys.hdrThumb;
    const made = await copy(c, key(link.claims.gallery, photo), "image/jpeg");
    if (made) return made;
    // A photo sent before grid copies had HDR has its plain one until its next Sync: a picture
    // whose source fails shows nothing, so the grid gets that instead.
    if (size === HDR_THUMB_SIZE) {
      const plain = keys.size(link.claims.gallery, "thumb", photo);
      return (await copy(c, plain, SIZES.thumb.type)) ?? refuse(c);
    }
    return refuse(c);
  }
  if (size !== "thumb" && size !== "web") return refuse(c);
  return (
    (await copy(c, keys.size(link.claims.gallery, size, photo), SIZES[size].type)) ?? refuse(c)
  );
});

app.get(`${API}/t/:id/zip/:zip`, async (c) => {
  const link = await linkFor(c);
  const zip = ZIPS.find((z) => z === c.req.param("zip"));
  // The ready-made zips are the whole gallery, so only a link to the whole gallery may have one.
  if (!link || zip === undefined || !canDownload(link) || link.record?.photos != null)
    return refuse(c);
  const body = await read(c, keys.zip(link.claims.gallery, zip));
  // Too big for one, or a new one is on its way: the page then downloads photo by photo.
  if (!body) return c.json({ error: "This gallery has no zip." }, 404);
  return object(body, "application/zip", NO_STORE, {
    "content-disposition": attachment(zipName(link.gallery.id, zip)),
  });
});

app.get(`${API}/t/:id/shares`, async (c) => {
  const link = await linkFor(c);
  if (!link || link.claims.kind !== "client") return refuse(c);
  // KV's free plan allows 1,000 listings a day, so one page reloading can't use them up.
  if (!(await inBurst(c, link, "list"))) return tooMany(c, TOO_FAST, MINUTE_S);
  const { live } = await listShares(c.env.LINKS, link.claims.id);
  const key = await signingKey(c.env);
  // A listing's first photos were taken when the share was made: any that left the gallery since
  // would show as broken thumbnails.
  const present = new Set(link.gallery.photos.map((p) => p.id));
  return c.json({
    shares: await Promise.all(
      live.map(async (s) => ({
        id: s.id,
        // Signed again from the same claims, so it is the same link the client first copied.
        url: `${SHARE}/${await signToken(shareClaims(link.claims, s.id, s.d), key)}`,
        count: s.n,
        download: s.d,
        made: s.m,
        photos: s.f.filter((id) => present.has(id)),
      })),
    ),
  });
});

app.post(`${API}/t/:id/shares`, async (c) => {
  const link = await linkFor(c);
  // A share can never make another link.
  if (!link || link.claims.kind !== "client") return refuse(c);
  let body: { photos?: unknown; download?: unknown } | null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  // A list on its own names no photos: it is refused, never read as "the whole gallery".
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return c.json({ error: "Send the photos to share." }, 400);
  let photos: string[] | null = null;
  if (body.photos !== undefined && body.photos !== null) {
    if (!Array.isArray(body.photos) || body.photos.length === 0)
      return c.json({ error: "Pick at least one photo." }, 400);
    const asked = new Set(body.photos);
    // Gallery order, and only photos that exist: an unknown id is dropped, not an error.
    photos = link.gallery.photos.filter((p) => asked.has(p.id)).map((p) => p.id);
    if (photos.length === 0) return c.json({ error: "Pick at least one photo." }, 400);
  }
  // One photo is a single photo's share; more, or the whole gallery, a collection: each as the
  // link allows.
  const may = sharing(link.claims);
  if (photos?.length === 1 ? !may.one : !may.sets) return refuse(c);
  const refused = await shareRefusal(c, link);
  if (refused) return refused;
  // A share never gets more than the link it came from.
  const download = body.download === true && link.claims.download;
  const id = newLinkId();
  const token = await signToken(shareClaims(link.claims, id, download), await signingKey(c.env));
  const record: ShareRecord = { photos, download, made: new Date().toISOString() };
  const first = photos ?? link.gallery.photos.map((p) => p.id);
  await putShare(c.env.LINKS, link.claims.id, id, record, first);
  // As the list shows it, so the page can show the share before KV's list does.
  return c.json(
    {
      id,
      url: `${SHARE}/${token}`,
      count: photos?.length ?? null,
      download,
      made: record.made,
      photos: first.slice(0, LISTED_PHOTOS),
    },
    201,
  );
});

app.delete(`${API}/t/:id/shares/:share`, async (c) => {
  const link = await linkFor(c);
  const share = c.req.param("share");
  if (!link || link.claims.kind !== "client" || !LINK_ID.test(share)) return refuse(c);
  // Only a burst is held back, on its own count: a share sent by mistake can always be stopped,
  // however many were made this hour.
  if (!(await inBurst(c, link, "revoke"))) return tooMany(c, TOO_FAST, MINUTE_S);
  if (!(await deleteShare(c.env.LINKS, link.claims.id, share)))
    return c.json({ error: "Not found." }, 404);
  return c.body(null, 204);
});

/** The page every refused share address lands on. */
const EXPIRED = "/link-expired/";

// A share address with its token cut off.
app.get(`${SHARE}/`, (c) => c.redirect(EXPIRED, 302));

app.get(`${SHARE}/:token/preview.jpg`, async (c) => {
  const link = await check(c.env, c.req.param("token"));
  if (!link || link.claims.kind !== "share") return refuse(c);
  // The same picture the page opens on, so the chat preview and the gallery agree.
  const body = await read(c, keys.size(link.claims.gallery, "crop", link.view.cover));
  return body ? object(body, SIZES.crop.type, NO_STORE) : refuse(c);
});

// A share address with a slash after it, as some apps add: the same page. Only an address that
// could be a token goes on; it is never kept, since the link may be deleted.
app.get(`${SHARE}/:token{[^/]+}/`, (c) => {
  const token = c.req.param("token");
  return c.redirect(TOKEN.test(token) ? `${SHARE}/${token}` : EXPIRED, 302);
});

app.get(`${SHARE}/:token{[^/]+}`, async (c) => {
  const token = c.req.param("token");
  const link = await check(c.env, token);
  if (!link || link.claims.kind !== "share") {
    // Counted like every other refusal, so guessing at links is slowed here too.
    const { success } = await c.env.LIMITER.limit({
      key: c.req.header("cf-connecting-ip") ?? "unknown",
    });
    if (!success) {
      c.header("retry-after", String(MINUTE_S));
      return c.text("Too many tries. Try again in a minute.", 429);
    }
    return c.redirect(EXPIRED, 302);
  }
  const shell = await c.env.SITE.fetch(new URL(`${SHARE}/`, c.req.url));
  if (!shell.ok) {
    await shell.body?.cancel();
    return c.text("The share page is unavailable.", 503);
  }
  const { title } = link.gallery;
  return sharePage(shell, {
    title,
    description: describeShare(title, link.view.photos.length, link.record?.photos == null),
    image: new URL(`${SHARE}/${token}/preview.jpg`, c.req.url).href,
  });
});

app.all("*", (c) => c.json({ error: "Not found." }, 404));

export default app;
