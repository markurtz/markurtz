// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the Worker remembers about links, in one KV namespace. Client links from Mark are stateless:
 * only a revoked one leaves a mark. Each share link a client makes has a record, keyed under the
 * client link it came from, so "Links you've made" is one prefix listing. Deleting a share removes
 * its record and puts it on the revoked list too; a share is for good once deleted.
 *
 * KV is eventually consistent: a revocation reaches every location within about a minute, which
 * is also how long a location may keep a read (READ_TTL).
 *
 * @module
 */

import type { Claims } from "./token.ts";

/** How long, in seconds, a location may serve a cached KV read. KV's minimum. */
export const READ_TTL = 60;
/** How many photo ids a share's listing carries, for the thumbnails in "Links you've made". */
export const LISTED_PHOTOS = 3;

/** A share link's record. */
export interface ShareRecord {
  /** Its fixed set of photos, in gallery order; null for the whole gallery. */
  readonly photos: readonly string[] | null;
  readonly download: boolean;
  /** When it was made, as an ISO time. */
  readonly made: string;
}

/** What the listing of a client link's shares carries for each, as KV metadata (under 1 KB). */
export interface ShareSummary {
  /** The share's token, so the list can copy its link again. */
  readonly t: string;
  /** How many photos it covers; null for the whole gallery. */
  readonly n: number | null;
  readonly d: boolean;
  readonly m: string;
  /** Its first few photos. */
  readonly f: readonly string[];
}

const revokedKey = (id: string): string => `revoked:${id}`;
const shareKey = (parent: string, id: string): string => `share:${parent}:${id}`;
const sharePrefix = (parent: string): string => `share:${parent}:`;

/**
 * Whether a checked token's link is still live: not revoked, and for a share, its record still
 * there and its client link not revoked. Gives the share's record, or null for a client link.
 */
export const liveRecord = async (
  kv: KVNamespace,
  claims: Claims,
): Promise<{ live: boolean; record: ShareRecord | null }> => {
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
  if (parent !== null || !record) return { live: false, record: null };
  return { live: true, record: record as ShareRecord };
};

/** Puts a link on the revoked list, for good. */
export const revoke = (kv: KVNamespace, id: string): Promise<void> => kv.put(revokedKey(id), "");

/** Stores a new share's record, with the summary its listing shows. */
export const putShare = (
  kv: KVNamespace,
  parent: string,
  id: string,
  token: string,
  record: ShareRecord,
  first: readonly string[],
): Promise<void> => {
  const summary: ShareSummary = {
    t: token,
    n: record.photos === null ? null : record.photos.length,
    d: record.download,
    m: record.made,
    f: first.slice(0, LISTED_PHOTOS),
  };
  return kv.put(shareKey(parent, id), JSON.stringify(record), { metadata: summary });
};

/** Every live share made from a client link, newest first. */
export const listShares = async (
  kv: KVNamespace,
  parent: string,
): Promise<(ShareSummary & { id: string })[]> => {
  const out: (ShareSummary & { id: string })[] = [];
  let cursor: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page needs the cursor of the one before
    const page: KVNamespaceListResult<ShareSummary> = await kv.list<ShareSummary>({
      prefix: sharePrefix(parent),
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const key of page.keys) {
      if (key.metadata)
        out.push({ ...key.metadata, id: key.name.slice(sharePrefix(parent).length) });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor !== undefined);
  return out.toSorted((a, b) => b.m.localeCompare(a.m));
};

/**
 * Deletes a share for good: its record goes, and its id joins the revoked list. Only a share made
 * from this client link is touched; false when there is none by that id.
 */
export const deleteShare = async (
  kv: KVNamespace,
  parent: string,
  id: string,
): Promise<boolean> => {
  if ((await kv.get(shareKey(parent, id))) === null) return false;
  await revoke(kv, id);
  await kv.delete(shareKey(parent, id));
  return true;
};
