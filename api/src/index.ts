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
import { keys, PHOTO_ID, SIZES, viewOf, type Gallery } from "./gallery.ts";
import { deleteShare, liveRecord, listShares, putShare, type ShareRecord } from "./links.ts";
import { importSecret, LINK_ID, newLinkId, signToken, verifyToken, type Claims } from "./token.ts";

/** The Worker's bindings: wrangler.jsonc names them. */
export interface Env {
  /** The private bucket of client galleries. */
  readonly PHOTOS: R2Bucket;
  /** The revoked list and the share records. */
  readonly LINKS: KVNamespace;
  /** The secret tokens are signed with; set with `wrangler secret put`, never in a file. */
  readonly SIGNING_SECRET: string;
  /** The site's Worker, for the share page's HTML. Absent in tests. */
  readonly SITE?: Fetcher;
  /** Caps failed checks per address. Absent in tests and local runs. */
  readonly LIMITER?: RateLimit;
}

/** Where the API lives. */
export const API = "/clients/api";
/** Where share pages live. */
export const SHARE = "/s";
/** The cookie that carries one link's token to its own photo routes. */
const cookieName = (id: string): string => `l_${id}`;
/** How long the cookie lives when the link has no expiry, in seconds: the page renews it on every visit. */
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
/** How long a browser may keep a photo, in seconds. Private: no shared cache ever stores one. */
const PHOTO_MAX_AGE = 60 * 60;
/** How long an isolate keeps a gallery.json it read, in ms. */
const GALLERY_TTL_MS = 60_000;
/** The one answer to every refused request. */
const REFUSED = { error: "This link no longer works." } as const;

type Ctx = Context<{ Bindings: Env }>;

/** gallery.json reads, kept briefly per isolate: a gallery page asks for hundreds of photos at once. */
const galleries = new Map<string, { at: number; gallery: Gallery | null }>();

const readGallery = async (env: Env, id: string): Promise<Gallery | null> => {
  const hit = galleries.get(id);
  if (hit && Date.now() - hit.at < GALLERY_TTL_MS) return hit.gallery;
  const object = await env.PHOTOS.get(keys.gallery(id));
  const gallery = object ? ((await object.json()) as Gallery) : null;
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
  if (c.env.LIMITER) {
    const address = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await c.env.LIMITER.limit({ key: address });
    if (!success) return c.json(REFUSED, 429);
  }
  return c.json(REFUSED, 403);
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

const object = (body: R2ObjectBody, type: string, extra: Record<string, string> = {}): Response =>
  new Response(body.body, {
    headers: {
      "content-type": type,
      "cache-control": `private, max-age=${PHOTO_MAX_AGE}`,
      etag: body.httpEtag,
      ...extra,
    },
  });

/** A file name safe for a Content-Disposition header. */
const attachment = (name: string): string =>
  `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`;

export const app = new Hono<{ Bindings: Env }>();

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
    secure: true,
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
    const body = await c.env.PHOTOS.get(keys.original(link.claims.gallery, photo));
    if (!body) return refuse(c);
    return object(body, body.httpMetadata?.contentType ?? "application/octet-stream", {
      "content-disposition": attachment(entry.file),
    });
  }
  if (size !== "thumb" && size !== "web") return refuse(c);
  const body = await c.env.PHOTOS.get(keys.size(link.claims.gallery, size, photo));
  return body ? object(body, SIZES[size].type) : refuse(c);
});

app.get(`${API}/t/:id/zip`, async (c) => {
  const link = await linkFor(c);
  // The ready-made zip is the whole gallery, so only a link to the whole gallery may have it.
  if (!link || !canDownload(link) || link.record?.photos != null) return refuse(c);
  const body = await c.env.PHOTOS.get(keys.zip(link.claims.gallery));
  if (!body) return refuse(c);
  return object(body, "application/zip", {
    "content-disposition": attachment(`${link.gallery.id}.zip`),
  });
});

app.get(`${API}/t/:id/shares`, async (c) => {
  const link = await linkFor(c);
  if (!link || link.claims.kind !== "client") return refuse(c);
  c.header("cache-control", "no-store");
  const shares = await listShares(c.env.LINKS, link.claims.id);
  return c.json({
    shares: shares.map((s) => ({
      id: s.id,
      url: `${SHARE}/${s.t}`,
      count: s.n,
      download: s.d,
      made: s.m,
      photos: s.f,
    })),
  });
});

app.post(`${API}/t/:id/shares`, async (c) => {
  const link = await linkFor(c);
  // A share can never make another link.
  if (!link || link.claims.kind !== "client") return refuse(c);
  let body: { photos?: unknown; download?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Send the photos to share." }, 400);
  }
  let photos: string[] | null = null;
  if (body.photos !== undefined && body.photos !== null) {
    if (!Array.isArray(body.photos) || body.photos.length === 0)
      return c.json({ error: "Pick at least one photo." }, 400);
    const asked = new Set(body.photos);
    // Gallery order, and only photos that exist: an unknown id is dropped, not an error.
    photos = link.gallery.photos.filter((p) => asked.has(p.id)).map((p) => p.id);
    if (photos.length === 0) return c.json({ error: "Pick at least one photo." }, 400);
  }
  // A share never gets more than the link it came from.
  const download = body.download === true && link.claims.download;
  const id = newLinkId();
  const claims: Claims = {
    id,
    gallery: link.claims.gallery,
    kind: "share",
    download,
    parent: link.claims.id,
    ...(link.claims.expires === undefined ? {} : { expires: link.claims.expires }),
  };
  const token = await signToken(claims, await signingKey(c.env));
  const record: ShareRecord = { photos, download, made: new Date().toISOString() };
  const first = photos ?? link.gallery.photos.map((p) => p.id);
  await putShare(c.env.LINKS, link.claims.id, id, token, record, first);
  return c.json(
    { id, url: `${SHARE}/${token}`, count: photos?.length ?? null, download, made: record.made },
    201,
  );
});

app.delete(`${API}/t/:id/shares/:share`, async (c) => {
  const link = await linkFor(c);
  const share = c.req.param("share");
  if (!link || link.claims.kind !== "client" || !LINK_ID.test(share)) return refuse(c);
  if (!(await deleteShare(c.env.LINKS, link.claims.id, share)))
    return c.json({ error: "Not found." }, 404);
  return c.body(null, 204);
});

/** The page every refused share address lands on. */
const EXPIRED = "/link-expired/";

const escapeAttr = (text: string): string =>
  text.replace(
    /[&"<>]/g,
    (ch) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[ch] ?? ch,
  );

app.get(`${SHARE}/:token/preview.jpg`, async (c) => {
  const link = await check(c.env, c.req.param("token"));
  if (!link || link.claims.kind !== "share") return refuse(c);
  const first = link.record?.photos ? link.view.photos[0]?.id : link.view.cover;
  const body = first ? await c.env.PHOTOS.get(keys.size(link.claims.gallery, "crop", first)) : null;
  return body ? object(body, SIZES.crop.type) : refuse(c);
});

app.get(`${SHARE}/:token{[^/]+}`, async (c) => {
  const token = c.req.param("token");
  const link = await check(c.env, token);
  if (!link || link.claims.kind !== "share") return c.redirect(EXPIRED, 302);
  const shell = c.env.SITE
    ? await c.env.SITE.fetch(new URL(`${SHARE}/`, c.req.url))
    : new Response("<!doctype html><html><head><title></title></head><body></body></html>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
  if (!shell.ok) return c.text("The share page is unavailable.", 503);
  const title = escapeAttr(link.gallery.title);
  const image = new URL(`${SHARE}/${token}/preview.jpg`, c.req.url).href;
  const tags = `<meta property="og:title" content="${title}"><meta property="og:image" content="${escapeAttr(image)}"><meta name="twitter:card" content="summary_large_image"><meta name="robots" content="noindex">`;
  // The site's own preview tags describe the empty share shell; this share's replace them. The
  // shell is built for /s/, one folder deep, but is served at /s/<token>, two deep, so its
  // relative links are made absolute.
  const html = (await shell.text())
    .replaceAll('="../', '="/')
    .replace(/<meta (?:property="og:[^"]*"|name="twitter:[^"]*"|name="robots")[^>]*>/g, "")
    .replace("</head>", `${tags}</head>`);
  const headers = new Headers(shell.headers);
  headers.set("cache-control", "private, no-store");
  headers.delete("content-length");
  return new Response(html, { status: 200, headers });
});

app.all("*", (c) => c.json({ error: "Not found." }, 404));

export default app;
