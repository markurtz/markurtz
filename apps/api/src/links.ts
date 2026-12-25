// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the Worker remembers about links, in one KV namespace. Client links from Mark are stateless:
 * only a revoked one leaves a mark. Each share link a client makes has a record, keyed under the
 * client link it came from, so "Links you've made" is one prefix listing. Deleting a share marks its
 * record deleted for a day, after which KV drops it; with no live record a share never opens
 * again. No record holds a working link: a share's token is signed again when it is listed.
 *
 * The free plan allows 1,000 KV writes and 1,000 listings a day for the whole account, so each
 * client link may make only so many shares an hour and a day (SHARES_PER_HOUR, SHARES_PER_DAY),
 * deleted ones included. Deleting is never held back by those counts, only by the rate limiter's
 * burst limit: a share that exists can be deleted, so deletes write about as often as shares were
 * made. KV's reads lag its writes by up to a minute, so a share this isolate has just deleted is
 * remembered here for that minute: it stops opening and leaves its listing at once, and a repeat
 * writes nothing.
 *
 * KV is eventually consistent: a revocation reaches every location within about a minute, which
 * is also how long a location may keep a read (READ_TTL).
 *
 * @module
 */

import type { Claims } from "@markurtz/media-contract/token";

/** How long, in seconds, a location may serve a cached KV read. KV's minimum. */
export const READ_TTL = 60;
/** How many photo ids a share's listing carries, for the thumbnails in "Links you've made". */
export const LISTED_PHOTOS = 3;

/** How many shares one client link may make in an hour, deleted ones included. Near enough:
 * KV's listing lags, so a burst can pass it by what the rate limiter lets through in that minute. */
export const SHARES_PER_HOUR = 30;
/** How many shares one client link may make in a day, deleted ones included, likewise. */
export const SHARES_PER_DAY = 100;
/** A minute, in seconds: how long a burst is held back. */
export const MINUTE_S = 60;
/** An hour, in seconds. */
export const HOUR_S = 60 * MINUTE_S;
/** A day, in seconds: the longer limit counts over it, and a deleted share is kept that long. */
export const DAY_S = 24 * HOUR_S;

/** A share link's record. */
export interface ShareRecord {
  /** Its fixed set of photos, in gallery order; null for the whole gallery. */
  readonly photos: readonly string[] | null;
  readonly download: boolean;
  /** When it was made, as an ISO time. */
  readonly made: string;
  /** When it was deleted, as an ISO time: it no longer opens. */
  readonly deleted?: string;
}

/** What the listing of a client link's shares carries for each, as KV metadata (under 1 KB). */
export interface ShareSummary {
  /** How many photos it covers; null for the whole gallery. */
  readonly n: number | null;
  readonly d: boolean;
  readonly m: string;
  /** Its first few photos. */
  readonly f: readonly string[];
  /** When it was deleted; none while it is live. */
  readonly x?: string;
}

/** A client link's shares, as one listing gives them. */
export interface Shares {
  /** The live ones, newest first. */
  readonly live: readonly (ShareSummary & { readonly id: string })[];
  /** How many were made in the last hour, deleted ones included. */
  readonly recent: number;
  /** How many were made in the last day, deleted ones included. */
  readonly today: number;
}

/** How long a client link's last-opened day is kept with no opening since: about 13 months. */
const SEEN_TTL_S = 400 * DAY_S;

const revokedKey = (id: string): string => `revoked:${id}`;
/** Where the day a client link was last opened is kept: the day only, no address, device or hour. */
const seenKey = (id: string): string => `seen:${id}`;

/**
 * Notes that a client link was opened today, at most one write a day for each link, so the client
 * list can say when a link was last used. The day only (UTC), in its value and its listing.
 */
export const noteOpened = async (kv: KVNamespace, id: string, day: string): Promise<void> => {
  if ((await kv.get(seenKey(id), { cacheTtl: READ_TTL })) === day) return;
  await kv.put(seenKey(id), day, { metadata: { t: day }, expirationTtl: SEEN_TTL_S });
};
const shareKey = (parent: string, id: string): string => `share:${parent}:${id}`;
const sharePrefix = (parent: string): string => `share:${parent}:`;

/**
 * Shares an isolate deleted, by namespace and key, with when: KV may still read them as live for
 * a minute (READ_TTL), so what this isolate answers goes by these meanwhile.
 */
const justDeleted = new WeakMap<KVNamespace, Map<string, number>>();

/** The keys this isolate deleted from a namespace in the last minute; older ones are dropped. */
const deletedHere = (kv: KVNamespace, now: number): Map<string, number> => {
  let mine = justDeleted.get(kv);
  if (!mine) justDeleted.set(kv, (mine = new Map()));
  for (const [key, at] of mine) if (now - at >= READ_TTL * 1000) mine.delete(key);
  return mine;
};

/**
 * Whether a checked token's link is still live: not revoked, and for a share, its record still
 * there, not deleted (here a minute ago, or anywhere) and its client link not revoked. Gives the
 * share's record, or null for a client link.
 */
export const liveRecord = async (
  kv: KVNamespace,
  claims: Claims,
  now = Date.now(),
): Promise<{ live: boolean; record: ShareRecord | null }> => {
  if (
    claims.kind === "share" &&
    claims.parent !== undefined &&
    deletedHere(kv, now).has(shareKey(claims.parent, claims.id))
  )
    return { live: false, record: null };
  const reads: Promise<unknown>[] = [kv.get(revokedKey(claims.id), { cacheTtl: READ_TTL })];
  if (claims.kind === "share" && claims.parent !== undefined) {
    reads.push(kv.get(revokedKey(claims.parent), { cacheTtl: READ_TTL }));
    reads.push(
      kv.get<ShareRecord>(shareKey(claims.parent, claims.id), { type: "json", cacheTtl: READ_TTL }),
    );
  }
  const [self, parent, record] = await Promise.all(reads);
  if (self !== null) return { live: false, record: null };
  if (claims.kind === "client") return { live: true, record: null };
  const share = record as ShareRecord | null | undefined;
  if (parent !== null || !share || share.deleted !== undefined)
    return { live: false, record: null };
  return { live: true, record: share };
};

/** Puts a link on the revoked list, for good. */
export const revoke = (kv: KVNamespace, id: string): Promise<void> => kv.put(revokedKey(id), "1");

/** Stores a new share's record, with the summary its listing shows. */
export const putShare = (
  kv: KVNamespace,
  parent: string,
  id: string,
  record: ShareRecord,
  first: readonly string[],
): Promise<void> => {
  const summary: ShareSummary = {
    n: record.photos === null ? null : record.photos.length,
    d: record.download,
    m: record.made,
    f: first.slice(0, LISTED_PHOTOS),
  };
  return kv.put(shareKey(parent, id), JSON.stringify(record), { metadata: summary });
};

/** Every share made from a client link: the live ones, and how many were made in the last hour and day. */
export const listShares = async (
  kv: KVNamespace,
  parent: string,
  now = Date.now(),
): Promise<Shares> => {
  const live: (ShareSummary & { id: string })[] = [];
  const gone = deletedHere(kv, now);
  const since = new Date(now - HOUR_S * 1000).toISOString();
  const sinceDay = new Date(now - DAY_S * 1000).toISOString();
  let recent = 0;
  let today = 0;
  let cursor: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page needs the cursor of the one before
    const page: KVNamespaceListResult<ShareSummary> = await kv.list<ShareSummary>({
      prefix: sharePrefix(parent),
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const { name, metadata } of page.keys) {
      if (!metadata) continue;
      if (metadata.m > since) recent++;
      if (metadata.m > sinceDay) today++;
      if (metadata.x === undefined && !gone.has(name))
        live.push({ ...metadata, id: name.slice(sharePrefix(parent).length) });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor !== undefined);
  return { live: live.toSorted((a, b) => b.m.localeCompare(a.m)), recent, today };
};

/**
 * Deletes a share for good, in one write: its record is marked deleted and KV drops it a day
 * later, once the day's count no longer needs it. Only a share made from this client link is
 * touched. True once it is gone, a share already deleted included, so a second tap on Delete
 * isn't an error; false when this link never made a share by that id.
 */
export const deleteShare = async (
  kv: KVNamespace,
  parent: string,
  id: string,
  now = Date.now(),
): Promise<boolean> => {
  const key = shareKey(parent, id);
  const gone = deletedHere(kv, now);
  if (gone.has(key)) return true;
  const { value, metadata } = await kv.getWithMetadata<ShareRecord, ShareSummary>(key, "json");
  if (!value || !metadata) return false;
  if (value.deleted !== undefined) return true;
  const deleted = new Date(now).toISOString();
  await kv.put(key, JSON.stringify({ ...value, deleted }), {
    metadata: { ...metadata, x: deleted },
    expirationTtl: DAY_S,
  });
  gone.set(key, now);
  return true;
};
