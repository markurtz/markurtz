// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Taking a whole item away.
 *
 * - A public item loses its record and its own file in the site. Its web copies stay on the host
 *   while the site still uses them, and a clean-up deletes them once no deploy of markurtz.com in
 *   the last 30 days used them.
 * - A client gallery's links are revoked and its files deleted at once, from the private bucket.
 *
 * @module
 */

import { existsSync, rmSync } from "node:fs";
import { relative } from "node:path";
import { keys } from "@markurtz/media-contract/gallery";
import { clientFromEnv, type LedgerEntry, ledgerKey, readJson } from "../shared/client.ts";
import { confirmed, InputError, type Job } from "../shared/job.ts";
import { pool } from "../shared/pool.ts";
import { siteDir } from "../shared/site.ts";
import { itemFileOf } from "./items.ts";
import { galleryOf } from "./links.ts";
import { itemOf, readRecord, recordPath } from "./records.ts";

/** What taking an item away did, or with `dryRun` would do. */
export interface Removed {
  readonly path: string;
  /** The site's files deleted (a public item's), from the site's folder. */
  readonly files: readonly string[];
  /** How many of its files the host keeps until a clean-up (a public item), or deletes (a gallery). */
  readonly hosted: number;
  /** The client links revoked (a gallery's). */
  readonly links: readonly string[];
  readonly removed: boolean;
}

/** Removes a client gallery: its links are revoked, then every file of it is deleted. */
const removeGallery = async (word: string, job: Job): Promise<Removed> => {
  const { path, id } = galleryOf(word);
  const client = clientFromEnv(job.dev === true);
  const files = await client.storage.list(`galleries/${id}/`);
  if (!files.includes(keys.gallery(id)))
    throw new InputError(`${path} has no gallery in ${client.name}`);
  const links = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(id))) ?? [];
  const result = (removed: boolean): Removed => ({
    path,
    files: [],
    hosted: files.length,
    links: links.map((l) => l.id),
    removed,
  });
  if (job.dryRun === true) return result(false);
  confirmed(job, [path], true);
  // Links first, so no one opens a gallery that is half gone.
  for (const l of links) client.kv(["put", `revoked:${l.id}`, "1"]);
  // gallery.json goes last: until it does, a run that stopped part way can be run again.
  const json = keys.gallery(id);
  await pool(
    files.filter((k) => k !== json),
    4,
    (k) => client.storage.delete(k),
  );
  await client.storage.delete(json);
  return result(true);
};

/**
 * Takes a whole item away: a public item's record and own file, or a client gallery with its
 * links and files. It runs only when `job.confirm` is the item's page path, as the person typed it.
 *
 * @throws InputError for an item with nothing to remove.
 */
export const removeItem = async (path: string, job: Job = {}): Promise<Removed> => {
  const item = itemOf(path);
  if (item.kind === "gallery") return removeGallery(path, job);
  const record = readRecord(item.path);
  const own = itemFileOf(item);
  const goes = [
    ...(record ? [recordPath(item.path)] : []),
    ...(own !== undefined && existsSync(own) ? [own] : []),
  ];
  if (!goes.length) throw new InputError(`${item.path} has no record and no file of its own`);
  const result = (removed: boolean): Removed => ({
    path: item.path,
    files: goes.map((f) => relative(siteDir(), f)),
    hosted: record?.files.length ?? 0,
    links: [],
    removed,
  });
  if (job.dryRun === true) return result(false);
  confirmed(job, [item.path], true);
  for (const f of goes) rmSync(f);
  return result(true);
};
