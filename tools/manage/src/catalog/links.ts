// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Client links: signed links to a client gallery, listed with the shares each has made, and
 * stopped for good. The links are recorded beside the gallery's photos in the private bucket, never in the
 * repo; the revoked list and the shares are in the client Worker's KV.
 *
 * @module
 */

import { keys } from "@markurtz/media-contract/gallery";
import {
  claimsIn,
  importSecret,
  LINK_ID,
  newLinkId,
  sharing,
  signToken,
  type Claims,
} from "@markurtz/media-contract/token";
import { InputError, type Job } from "../shared/job.ts";
import {
  type Client,
  clientFromEnv,
  type LedgerEntry,
  ledgerKey,
  readJson,
  updateJson,
} from "../shared/client.ts";
import { itemOf } from "./records.ts";

const SECONDS_PER_DAY = 86_400;

/** The gallery a word names, as `studio/clients/<name>`, and its name. */
export const galleryOf = (word: string): { path: string; id: string } => {
  const item = itemOf(word);
  if (item.kind !== "gallery")
    throw new InputError(`${item.path} is not a client gallery: name one as studio/clients/<name>`);
  return { path: item.path, id: item.slug };
};

/** A link's address: the client page, with the token after the #, so it never reaches a server log. */
const linkUrl = (client: Client, token: string): string =>
  `${client.origin}/studio/clients/#${token}`;

/** What a client link lets its client do: download the originals, share single photos, make collections to share. */
export interface LinkRights {
  readonly download: boolean;
  readonly shareOne: boolean;
  readonly shareSets: boolean;
}

/** The longest a link can be told to last: a hundred years, which a date can still say. */
const MOST_DAYS = 36_500;

/** When a link made now stops working, in seconds since 1970, given the days it lasts. */
const expiresIn = (days: number, now = Date.now()): number =>
  Math.floor(now / 1000) + days * SECONDS_PER_DAY;

/**
 * Makes a client link and records it in the gallery's ledger.
 *
 * @returns The new link.
 */
export const makeLink = async (
  client: Client,
  gallery: string,
  opts: LinkRights & { readonly days?: number; readonly note?: string },
  now = Date.now(),
): Promise<LedgerEntry> => {
  const claims: Claims = Object.assign(
    {
      id: newLinkId(),
      gallery,
      kind: "client" as const,
      download: opts.download,
      shareOne: opts.shareOne,
      shareSets: opts.shareSets,
    },
    opts.days === undefined ? {} : { expires: expiresIn(opts.days, now) },
  );
  const token = await signToken(claims, await importSecret(client.secret));
  const entry: LedgerEntry = Object.assign(
    { id: claims.id, token, download: claims.download, made: new Date(now).toISOString() },
    claims.expires === undefined ? {} : { expires: claims.expires },
    opts.note === undefined ? {} : { note: opts.note },
  );
  // Added to the ledger as it is now, so two links made at once both stay listed.
  await updateJson<LedgerEntry[]>(client.storage, ledgerKey(gallery), (ledger) => [
    ...(ledger ?? []),
    entry,
  ]);
  return entry;
};

/**
 * The links on the revoked list, read in one listing; undefined when the list can't be read
 * (offline, wrangler not signed in), so no link is called live on a guess.
 */
export const revokedIds = async (client: Client): Promise<ReadonlySet<string> | undefined> => {
  try {
    const listed = JSON.parse(await client.kv(["list", "--prefix", "revoked:"])) as {
      readonly name: string;
    }[];
    return new Set(listed.map((k) => k.name.slice("revoked:".length)));
  } catch {
    return undefined;
  }
};

/** A share a client made from a link, as KV lists it. */
interface ShareKey {
  readonly name: string;
  readonly metadata?: { n: number | null; d: boolean; m: string; x?: string };
}

/** One link in a list: its state, and for a live one its address and the shares it made. */
export interface LinkRow extends LinkRights {
  readonly gallery: string;
  readonly id: string;
  readonly made: string;
  /** The day it was last opened (the client Worker keeps the day only), if it has been. */
  readonly opened?: string;
  /** The day it stops working, if it ever does. */
  readonly ends?: string;
  /** `unknown` when the revoked list couldn't be read: it may be revoked, so it has no address. */
  readonly state: "live" | "expired" | "revoked" | "unknown";
  readonly note?: string;
  readonly url?: string;
  readonly shares: readonly {
    readonly id: string;
    readonly download: boolean;
    readonly photos: number | "all";
    readonly made: string;
  }[];
}

/**
 * The day each client link was last opened, as the client Worker keeps it: one listing for every
 * link. None when it can't be read, so the list still shows.
 */
const openedDays = async (client: Client): Promise<Map<string, string>> => {
  try {
    const seen = JSON.parse(await client.kv(["list", "--prefix", "seen:"])) as {
      readonly name: string;
      readonly metadata?: { readonly t?: unknown };
    }[];
    return new Map(
      seen.flatMap(({ name, metadata }) =>
        typeof metadata?.t === "string" ? [[name.slice("seen:".length), metadata.t]] : [],
      ),
    );
  } catch {
    return new Map();
  }
};

/** Every link of a gallery, oldest first. */
export const linksOf = async (
  client: Client,
  gallery: string,
  now = Date.now(),
): Promise<LinkRow[]> => {
  const ledger = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(gallery))) ?? [];
  const opened = ledger.length ? await openedDays(client) : new Map<string, string>();
  const revoked = ledger.length ? await revokedIds(client) : new Set<string>();
  // Every share of the gallery's links in one listing, by the link that made it.
  const shared = Map.groupBy(
    revoked && ledger.length
      ? (JSON.parse(await client.kv(["list", "--prefix", "share:"])) as ShareKey[])
      : [],
    (s) => s.name.split(":")[1] as string,
  );
  return ledger.map((link) => {
    // What it allows is in its own token: one made before sharing was asked shares both.
    const may = sharing(claimsIn(link.token) ?? { ...link, gallery, kind: "client" });
    const state =
      revoked === undefined
        ? "unknown"
        : revoked.has(link.id)
          ? "revoked"
          : link.expires !== undefined && link.expires * 1000 < now
            ? "expired"
            : "live";
    const shares =
      state === "live"
        ? (shared.get(link.id) ?? [])
            // A share the client deleted is gone within the hour.
            .filter((s) => s.metadata?.x === undefined)
            .map((s) => ({
              id: s.name.split(":")[2] as string,
              download: s.metadata?.d === true,
              photos: (s.metadata?.n ?? "all") as number | "all",
              made: s.metadata?.m.slice(0, 10) ?? "",
            }))
        : [];
    const day = opened.get(link.id);
    return Object.assign(
      {
        gallery,
        id: link.id,
        download: link.download,
        shareOne: may.one,
        shareSets: may.sets,
        made: link.made.slice(0, 10),
        state,
      },
      day === undefined ? {} : { opened: day },
      link.expires === undefined
        ? {}
        : { ends: new Date(link.expires * 1000).toISOString().slice(0, 10) },
      link.note === undefined ? {} : { note: link.note },
      state === "live" ? { url: linkUrl(client, link.token) } : {},
      { shares },
    ) as LinkRow;
  });
};

/** Every gallery in the bucket, by name. */
export const galleriesIn = async (client: Client): Promise<string[]> =>
  (await client.storage.list("galleries/"))
    .filter((k) => k.endsWith("/gallery.json"))
    .map((k) => k.split("/")[1] as string);

/** A new link, and its address. */
export type NewLink = Pick<LedgerEntry, "id" | "download" | "expires"> &
  Pick<LinkRights, "shareOne" | "shareSets"> & {
    readonly path: string;
    /** Its address; none on a dry run, which makes no link. */
    readonly url?: string;
  };

/**
 * Makes a client link to a gallery.
 *
 * @param opts `download` lets the client download the originals and the zip, `shareOne` share
 *   single photos and `shareSets` make collections to share (both, when left out); `days` stops it
 *   working after that many days (never otherwise); `note` says what it is for.
 * @throws InputError for a gallery the bucket lacks, or days that aren't a whole number above 0.
 */
export const linkGallery = async (
  path: string,
  opts: Partial<LinkRights> & { readonly days?: number; readonly note?: string },
  job: Job = {},
): Promise<NewLink> => {
  const { path: at, id } = galleryOf(path);
  const { days, note } = opts;
  if (days !== undefined && !(Number.isInteger(days) && days > 0 && days <= MOST_DAYS))
    throw new InputError(`a link lasts a whole number of days, at most ${MOST_DAYS}`);
  const client = clientFromEnv(job.dev === true);
  if (!(await client.storage.has(keys.gallery(id))))
    throw new InputError(`${at} has no gallery in ${client.name}: send its photos first`);
  const download = opts.download === true;
  // Sharing is asked of every new link; left out, a link shares as links always have.
  const shareOne = opts.shareOne !== false;
  const shareSets = opts.shareSets !== false;
  if (job.dryRun === true)
    return {
      path: at,
      id: "",
      download,
      shareOne,
      shareSets,
      // When it would stop working, as the link made now would say.
      ...(days === undefined ? {} : { expires: expiresIn(days) }),
    };
  const entry = await makeLink(
    client,
    id,
    Object.assign(
      { download, shareOne, shareSets },
      days === undefined ? {} : { days },
      note === undefined ? {} : { note },
    ),
  );
  return {
    path: at,
    id: entry.id,
    download: entry.download,
    shareOne,
    shareSets,
    ...(entry.expires === undefined ? {} : { expires: entry.expires }),
    url: linkUrl(client, entry.token),
  };
};

/** Every client link, live or not, of one gallery or all, with the shares each made. */
export const listLinks = async (path?: string, job: Job = {}): Promise<LinkRow[]> => {
  const client = clientFromEnv(job.dev === true);
  const ids = path === undefined ? await galleriesIn(client) : [galleryOf(path).id];
  return (await Promise.all(ids.map((g) => linksOf(client, g)))).flat();
};

/**
 * Stops a client link, and the shares it made, for good: within a minute.
 *
 * @throws InputError for an id that isn't a link's.
 */
export const revokeLink = async (
  id: string,
  job: Job = {},
): Promise<{ revoked: string; written: boolean }> => {
  if (!LINK_ID.test(id)) throw new InputError(`"${id}" is not a link id`);
  if (job.dryRun === true) return { revoked: id, written: false };
  // The value is never read, but wrangler refuses an empty one.
  await clientFromEnv(job.dev === true).kv(["put", `revoked:${id}`, "1"]);
  return { revoked: id, written: true };
};
