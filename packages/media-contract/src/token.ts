// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Client and share link tokens: a small JSON claim and its HMAC-SHA256 signature, each base64url,
 * joined by a dot. The Worker checks them on every request, and the gallery tool mints client
 * links with the same code and the same secret, so the two can never disagree. Web Crypto only,
 * so it runs in a Worker and in Node alike.
 *
 * A token holds no name, email or anything else about a person: an id, the gallery, its kind and
 * its rights, an optional expiry, and for a share, the id of the client link it came from.
 *
 * @module
 */

/**
 * The token format's version, so a later format can be told apart. Version 2 client links say
 * what their client may share; version 1, the links sent before, never did.
 */
const TOKEN_VERSION = 2;
/** The links sent before sharing was asked: read as they always were, never made any more. */
const LEGACY_VERSION = 1;
/** Random bytes in a link id: 96 bits, never guessed in practice. */
const ID_BYTES = 12;
/** What a gallery id may look like: it is also a folder name in the bucket. */
export const GALLERY_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** What a link id looks like: ID_BYTES of base64url. */
export const LINK_ID = /^[A-Za-z0-9_-]{16}$/;
/** What a token looks like in an address: two base64url parts with a dot between. */
export const TOKEN_SHAPE = /^[\w-]+\.[\w-]+$/;
/**
 * The addresses the Worker answers at and the client page asks: its API, a share's page
 * (`/s/<token>`) and the page a link that no longer works is sent to.
 */
export const ROUTES = { api: "/clients/api", share: "/s", expired: "/link-expired/" } as const;
/** The longest token accepted, so an attacker can't make the Worker hash megabytes. */
export const MAX_TOKEN_LENGTH = 512;
/** The shortest signing secret accepted, in bytes. */
const MIN_SECRET_BYTES = 32;

/** A client link, from Mark, or a share link, made by a client. */
export type LinkKind = "client" | "share";

/** What a valid token allows. */
export interface Claims {
  /** The link's id: the key for the revoked list and, for a share, its record. */
  readonly id: string;
  /** The gallery it opens. */
  readonly gallery: string;
  readonly kind: LinkKind;
  /** Whether it may download originals and the zip. */
  readonly download: boolean;
  /**
   * For a client link: whether its client may share single photos, and make collections (some
   * photos, or the whole gallery) to share. Every client link made now says both; only a link
   * sent before they were asked (a version 1 token) has neither, and allows both, as it always
   * did. A share link never makes another.
   */
  readonly shareOne?: boolean;
  readonly shareSets?: boolean;
  /** When it stops working, in seconds since 1970; none means it never expires. */
  readonly expires?: number;
  /** For a share, the client link it was made from. */
  readonly parent?: string;
}

/** The claim as stored in the token, with short keys. */
interface Wire {
  v: number;
  i: string;
  g: string;
  k: "c" | "s";
  d: 0 | 1;
  /** Shares single photos, makes collections to share: on every version 2 client link, else absent. */
  o?: 0 | 1;
  m?: 0 | 1;
  e?: number;
  p?: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Bytes to base64url, with no padding. */
export const toBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

/**
 * base64url to bytes; undefined when it isn't base64url, or isn't the one way to write its bytes:
 * a last character with spare bits set decodes to the same bytes as the plain one, and would let
 * one signature be written four ways.
 */
export const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> | undefined => {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return undefined;
  const padded =
    text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return toBase64Url(bytes) === text ? bytes : undefined;
  } catch {
    return undefined;
  }
};

/** A new random link id. None starts with a dash, which a command line would take for a flag. */
export const newLinkId = (): string => {
  const id = toBase64Url(crypto.getRandomValues(new Uint8Array(ID_BYTES)));
  return id.startsWith("-") ? newLinkId() : id;
};

/** The signing key, from the secret's text. Throws when the secret is too short. */
export const importSecret = async (secret: string): Promise<CryptoKey> => {
  const raw = encoder.encode(secret);
  if (raw.length < MIN_SECRET_BYTES)
    throw new Error(`The signing secret must be at least ${MIN_SECRET_BYTES} bytes`);
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
};

/**
 * The claims in the token's short form.
 *
 * @throws For a client link that doesn't say what it may share: a link is never made that would
 *   read as one sent before, with every right.
 */
const toWire = (c: Claims): Wire => {
  if (c.kind === "client" && (c.shareOne === undefined || c.shareSets === undefined))
    throw new Error(
      "a client link says whether its client may share single photos and collections",
    );
  const wire: Wire = {
    v: TOKEN_VERSION,
    i: c.id,
    g: c.gallery,
    k: c.kind === "client" ? "c" : "s",
    d: c.download ? 1 : 0,
  };
  if (c.shareOne !== undefined) wire.o = c.shareOne ? 1 : 0;
  if (c.shareSets !== undefined) wire.m = c.shareSets ? 1 : 0;
  if (c.expires !== undefined) wire.e = c.expires;
  if (c.parent !== undefined) wire.p = c.parent;
  return wire;
};

const fromWire = (w: unknown): Claims | undefined => {
  if (typeof w !== "object" || w === null) return undefined;
  const { v, i, g, k, d, o, m, e, p } = w as Partial<Wire>;
  if ((v !== TOKEN_VERSION && v !== LEGACY_VERSION) || typeof i !== "string" || !LINK_ID.test(i))
    return undefined;
  if (typeof g !== "string" || !GALLERY_ID.test(g)) return undefined;
  if ((k !== "c" && k !== "s") || (d !== 0 && d !== 1)) return undefined;
  if (e !== undefined && !Number.isSafeInteger(e)) return undefined;
  if (![undefined, 0, 1].includes(o) || ![undefined, 0, 1].includes(m)) return undefined;
  // A version 2 client link says both; a share link, or any link sent before, says neither. A
  // token that lost them is refused, so it can never read as an old link with every right.
  const says = k === "c" && v === TOKEN_VERSION;
  if (says ? o === undefined || m === undefined : o !== undefined || m !== undefined)
    return undefined;
  if (k === "s" ? typeof p !== "string" || !LINK_ID.test(p) : p !== undefined) return undefined;
  return {
    id: i,
    gallery: g,
    kind: k === "c" ? "client" : "share",
    download: d === 1,
    ...(o === undefined ? {} : { shareOne: o === 1 }),
    ...(m === undefined ? {} : { shareSets: m === 1 }),
    ...(e === undefined ? {} : { expires: e }),
    ...(p === undefined ? {} : { parent: p }),
  };
};

/**
 * What a client link lets its client share: single photos, and collections. A share link shares
 * nothing; a client link made before these were asked shares both.
 */
export const sharing = (c: Claims): { readonly one: boolean; readonly sets: boolean } =>
  c.kind === "share"
    ? { one: false, sets: false }
    : { one: c.shareOne ?? true, sets: c.shareSets ?? true };

/**
 * The claims a token says it holds, unchecked: for the tool, reading back a link it made itself and
 * recorded. Never for a token that came from anyone else.
 */
export const claimsIn = (token: string): Claims | undefined => {
  if (token.length > MAX_TOKEN_LENGTH) return undefined;
  const parts = token.split(".");
  const body = parts.length === 2 ? fromBase64Url(parts[0] as string) : undefined;
  if (!body) return undefined;
  try {
    return fromWire(JSON.parse(decoder.decode(body)));
  } catch {
    return undefined;
  }
};

/**
 * Signs claims into a token.
 *
 * @throws For claims {@link verifyToken} would refuse (a share with no parent, an expiry that is
 *   no whole number, an id of the wrong shape), so no link is ever made that can't open.
 */
export const signToken = async (claims: Claims, key: CryptoKey): Promise<string> => {
  const wire = toWire(claims);
  if (!fromWire(wire)) throw new Error("these claims are not ones a link can hold");
  const body = toBase64Url(encoder.encode(JSON.stringify(wire)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return `${body}.${toBase64Url(sig)}`;
};

/**
 * The claims of a token whose signature holds and that has not expired; undefined for anything
 * else. It says nothing about why, so callers can't tell a forged token from an expired one.
 */
export const verifyToken = async (
  token: string,
  key: CryptoKey,
  now = Date.now(),
): Promise<Claims | undefined> => {
  if (token.length > MAX_TOKEN_LENGTH) return undefined;
  const [body, sig, extra] = token.split(".");
  if (body === undefined || sig === undefined || extra !== undefined) return undefined;
  const sigBytes = fromBase64Url(sig);
  const bodyBytes = fromBase64Url(body);
  if (!sigBytes || !bodyBytes) return undefined;
  // crypto.subtle.verify compares in constant time.
  if (!(await crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(body)))) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bodyBytes));
  } catch {
    return undefined;
  }
  const claims = fromWire(parsed);
  if (!claims) return undefined;
  if (claims.expires !== undefined && claims.expires * 1000 <= now) return undefined;
  return claims;
};
