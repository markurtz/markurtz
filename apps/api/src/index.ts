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
 * - `GET /clients/api/t/<id>/photo/<photo>/<thumb|web|original>` and `GET /clients/api/t/<id>/zip`.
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
  keys,
  PHOTO_ID,
  SIZES,
  viewOf,
  type Gallery,
} from "@markurtz/media-contract/gallery";
import {
  importSecret,
  LINK_ID,
  newLinkId,
  signToken,
  verifyToken,
  type Claims,
} from "@markurtz/media-contract/token";
import {
  deleteShare,
  liveRecord,
  listShares,
  LISTED_PHOTOS,
  putShare,
  SHARES_PER_HOUR,
  type ShareRecord,
} from "./links.ts";
import { describeShare, sharePage } from "./page.ts";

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
  /** Caps refused requests per address, and shares made or deleted at once per client link. */
  readonly LIMITER: RateLimit;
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
/** How long a browser may keep a photo, in seconds. Private: no shared cache ever stores one. */
const PHOTO_MAX_AGE = 60 * 60;
/** How long an isolate keeps a gallery.json it read, in ms. */
const GALLERY_TTL_MS = 60_000;
/** What a client sees after making or deleting too many shares. */
const TOO_MANY = { error: "That's a lot of links at once. Try again in an hour." } as const;
/** The one answer to every refused request. */
const REFUSED = { error: "This link no longer works." } as const;

type Ctx = Context<{ Bindings: Env }>;

/** gallery.json reads, kept briefly per isolate: a gallery page asks for hundreds of photos at once. */
const galleries = new Map<string, { at: number; gallery: Gallery }>();

const readGallery = async (env: Env, id: string): Promise<Gallery | null> => {
  const hit = galleries.get(id);
  if (hit && Date.now() - hit.at < GALLERY_TTL_MS) return hit.gallery;
  const object = await env.PHOTOS.get(keys.gallery(id));
  // A missing gallery isn't kept: its link works as soon as its upload lands.
  if (!object) return null;
  const gallery = (await object.json()) as Gallery;
  galleries.set(id, { at: Date.now(), gallery });
  return gallery;
};

/** The signing key, imported once per isolate and secret. */
let signing: { secret: string; key: Promise<CryptoKey> } | undefined;
const signingKey = (env: Env): Promise<CryptoKey> => {
  if (signing?.secret !== env.SIGNING_SECRET)
    signing = { secret: env.SIGNING_SECRET, key: importSecret(env.SIGNING_SECRET) };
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
  return { claims, record, gallery, view: viewOf(gallery, record?.photos ?? undefined) };
};

/** May this link download? A share only when its client allowed it, and never more than its token says. */
const canDownload = (link: Link): boolean =>
  link.claims.download && (link.record?.download ?? true);

/** The same refusal for everything, after counting it against the caller's address. */
const refuse = async (c: Ctx): Promise<Response> => {
  const address = c.req.header("cf-connecting-ip") ?? "unknown";
  const { success } = await c.env.LIMITER.limit({ key: address });
  return c.json(REFUSED, success ? 403 : 429);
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
  extra: Record<string, string> = {},
  status = 200,
): Response =>
  new Response("body" in file ? file.body : null, {
    status,
    headers: {
      "content-type": type,
      "content-length": String(file.size),
      "cache-control": `private, max-age=${PHOTO_MAX_AGE}`,
      etag: file.httpEtag,
      ...extra,
    },
  });

/**
 * A film copy, whole or the byte range the player asked for (206, with its Content-Range). A range
 * that runs past the end is cut at the end, as RFC 9110 says: `bytes=-n` with n past the size is
 * the whole file.
 */
const filmResponse = (body: R2Object | R2ObjectBody): Response => {
  const r = body.range as { offset?: number; length?: number; suffix?: number } | undefined;
  const start =
    r?.suffix === undefined
      ? Math.min(r?.offset ?? 0, body.size)
      : Math.max(0, body.size - r.suffix);
  const length = Math.min(r?.suffix ?? r?.length ?? body.size, body.size - start);
  const partial = r !== undefined && (start > 0 || length < body.size);
  return object(
    body,
    "video/mp4",
    {
      "accept-ranges": "bytes",
      "content-length": String(length),
      ...(partial ? { "content-range": `bytes ${start}-${start + length - 1}/${body.size}` } : {}),
    },
    partial ? 206 : 200,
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

/**
 * Whether a client link may make one more share now. The listing settles the hour's count but
 * lags writes by up to a minute, so the rate limiter holds back a burst meanwhile.
 */
const mayMakeShare = async (c: Ctx, link: Link): Promise<boolean> => {
  const { success } = await c.env.LIMITER.limit({ key: `shares:${link.claims.id}` });
  if (!success) return false;
  const { recent } = await listShares(c.env.LINKS, link.claims.id);
  return recent < SHARES_PER_HOUR;
};

/**
 * Whether a client link may delete one more share now. Only a burst is held back, on its own
 * count: a share sent by mistake can always be stopped, however many were made this hour, and
 * each share can be deleted once, so deletes never write more than shares made.
 */
const mayDeleteShare = async (c: Ctx, link: Link): Promise<boolean> =>
  (await c.env.LIMITER.limit({ key: `revoke:${link.claims.id}` })).success;

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  await next();
  c.header("referrer-policy", "no-referrer");
  c.header("x-robots-tag", "noindex");
  c.header("x-content-type-options", "nosniff");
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
  c.header("cache-control", "no-store");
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
    return object(body, body.httpMetadata?.contentType ?? "application/octet-stream", {
      "content-disposition": attachment(entry.file),
    });
  }
  const copy = filmCopyOf(entry, size);
  if (copy !== undefined) {
    // A player asks for a film in pieces, so it can start at once and seek.
    let film: R2Object | R2ObjectBody | null;
    try {
      film = await read(c, keys.film(link.claims.gallery, photo, copy), {
        range: c.req.raw.headers,
      });
    } catch (error) {
      // R2 refuses a range that starts past the end; any other failure is the server's.
      if (!c.req.header("range") || !/range/i.test(String(error))) throw error;
      return c.body(null, 416);
    }
    return film ? filmResponse(film) : refuse(c);
  }
  if (size !== "thumb" && size !== "web") return refuse(c);
  const body = await read(c, keys.size(link.claims.gallery, size, photo));
  return body ? object(body, SIZES[size].type) : refuse(c);
});

app.get(`${API}/t/:id/zip`, async (c) => {
  const link = await linkFor(c);
  // The ready-made zip is the whole gallery, so only a link to the whole gallery may have it.
  if (!link || !canDownload(link) || link.record?.photos != null) return refuse(c);
  const body = await read(c, keys.zip(link.claims.gallery));
  // Too big for one, or a new one is on its way: the page then downloads photo by photo.
  if (!body) return c.json({ error: "This gallery has no zip." }, 404);
  return object(body, "application/zip", {
    "content-disposition": attachment(`${link.gallery.id}.zip`),
  });
});

app.get(`${API}/t/:id/shares`, async (c) => {
  const link = await linkFor(c);
  if (!link || link.claims.kind !== "client") return refuse(c);
  // KV's free plan allows 1,000 listings a day, so one page reloading can't use them up.
  const { success } = await c.env.LIMITER.limit({ key: `list:${link.claims.id}` });
  if (!success) return c.json(TOO_MANY, 429);
  c.header("cache-control", "no-store");
  const { live } = await listShares(c.env.LINKS, link.claims.id);
  const key = await signingKey(c.env);
  return c.json({
    shares: await Promise.all(
      live.map(async (s) => ({
        id: s.id,
        // Signed again from the same claims, so it is the same link the client first copied.
        url: `${SHARE}/${await signToken(shareClaims(link.claims, s.id, s.d), key)}`,
        count: s.n,
        download: s.d,
        made: s.m,
        photos: s.f,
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
  if (!(await mayMakeShare(c, link))) return c.json(TOO_MANY, 429);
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
  if (!(await mayDeleteShare(c, link))) return c.json(TOO_MANY, 429);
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
  const first = link.record?.photos ? link.view.photos[0]?.id : link.view.cover;
  const body = first ? await read(c, keys.size(link.claims.gallery, "crop", first)) : null;
  return body ? object(body, SIZES.crop.type) : refuse(c);
});

// A share address with a slash after it, as some apps add: the same page.
app.get(`${SHARE}/:token{[^/]+}/`, (c) => c.redirect(`${SHARE}/${c.req.param("token")}`, 301));

app.get(`${SHARE}/:token{[^/]+}`, async (c) => {
  const token = c.req.param("token");
  const link = await check(c.env, token);
  if (!link || link.claims.kind !== "share") return c.redirect(EXPIRED, 302);
  const shell = await c.env.SITE.fetch(new URL(`${SHARE}/`, c.req.url));
  if (!shell.ok) return c.text("The share page is unavailable.", 503);
  const { title } = link.gallery;
  return sharePage(shell, {
    title,
    description: describeShare(title, link.view.photos.length, link.record?.photos == null),
    image: new URL(`${SHARE}/${token}/preview.jpg`, c.req.url).href,
  });
});

app.all("*", (c) => c.json({ error: "Not found." }, 404));

export default app;
