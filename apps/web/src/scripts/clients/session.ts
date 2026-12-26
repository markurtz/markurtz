// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the client Worker answers when a link is opened, and where that link's photos live.
 *
 * @module
 */

import type {
  Download,
  FilmCopy,
  Gallery,
  HDR_SIZE,
  HDR_THUMB_SIZE,
} from "@markurtz/media-contract/gallery";
import { ROUTES, TOKEN_SHAPE } from "@markurtz/media-contract/token";

/** The Worker's answer to a link. */
export interface Session {
  readonly link: {
    readonly id: string;
    readonly kind: "client" | "share";
    readonly download: boolean;
    /** Whether its client may share single photos, and collections; a share link shares nothing. */
    readonly shareOne?: boolean;
    readonly shareSets?: boolean;
    readonly whole: boolean;
  };
  readonly gallery: Gallery;
  /** Where this link's photos and shares live: `/clients/api/t/<id>/`. */
  readonly base: string;
}

/**
 * Whether a link may share this many photos: one is a single photo's share, more (or the whole
 * gallery, null) a collection. A Worker that doesn't say yet allows both, as it always did.
 */
export const canShare = (s: Session | undefined, n: number | null): boolean =>
  s?.link.kind === "client" && (n === 1 ? s.link.shareOne !== false : s.link.shareSets !== false);

/** Where the client Worker answers. */
export const API = `${ROUTES.api}/`;

/** Whether an address's `#…` is a link's token, and not a place on the page such as `#main`. */
export const isToken = (text: string): boolean => TOKEN_SHAPE.test(text);

/** A request with the link's cookie. Undefined when there was no answer at all, as when offline. */
export const ask = async (url: string, init: RequestInit = {}): Promise<Response | undefined> => {
  try {
    return await fetch(url, { credentials: "same-origin", ...init });
  } catch {
    return undefined;
  }
};

/**
 * Asks the Worker about a token. Undefined when the link no longer works (403); too many tries
 * (429) throws like any other failure, so the page offers to try again and keeps the saved link.
 */
export const openSession = async (token: string): Promise<Session | undefined> => {
  const res = await fetch(`${API}session`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    credentials: "same-origin",
  });
  if (res.status === 403) return undefined;
  if (!res.ok) throw new Error(`session: ${res.status}`);
  return (await res.json()) as Session;
};

/**
 * Whether a token's link still works, asked in the way that opens nothing: the Worker sets no
 * cookie, sends no gallery and notes no visit. Only a plain no (403) is a no; any other answer
 * that isn't a yes throws, so the caller keeps what it has.
 */
export const linkAlive = async (token: string): Promise<boolean> => {
  const res = await fetch(`${API}alive`, {
    headers: { authorization: `Bearer ${token}` },
    credentials: "omit",
  });
  if (res.status === 403) return false;
  if (!res.ok) throw new Error(`alive: ${res.status}`);
  return true;
};

/** Each gallery's fingerprints by photo id, made once per gallery the Worker sent. */
const prints = new WeakMap<Session["gallery"], Map<string, string | undefined>>();
const fpOf = (s: Session, id: string): string | undefined => {
  let byId = prints.get(s.gallery);
  if (!byId) {
    byId = new Map(s.gallery.photos.map((p) => [p.id, p.fp]));
    prints.set(s.gallery, byId);
  }
  return byId.get(id);
};

/**
 * A photo's address for the open link. A re-edit keeps the photo's id, so the address carries its
 * fingerprint too: a browser that kept the old picture asks for the new one.
 */
export const photoUrl = (
  s: Session,
  id: string,
  size:
    | "thumb"
    | "web"
    | typeof HDR_SIZE
    | typeof HDR_THUMB_SIZE
    | "original"
    | Download
    | `film-${FilmCopy}`,
): string => {
  const fp = fpOf(s, id);
  return `${s.base}photo/${id}/${size}${fp ? `?v=${fp.slice(0, 12)}` : ""}`;
};
