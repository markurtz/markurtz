// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Taking a whole item away.
 *
 * - A public item loses its record and its own file in the site; one with a page folder loses the
 *   whole folder (its page, record, recipe or body and anything else in it). Its web copies stay on the host
 *   while the site still uses them, and a clean-up deletes them once no deploy of markurtz.com in
 *   the last 30 days used them.
 * - A client gallery's links are revoked and its files deleted at once, from the private bucket.
 *
 * @module
 */

import { existsSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { dirname, relative, sep } from "node:path";
import { keys } from "@markurtz/media-contract/gallery";
import { PAGE_NAME, RECORD_NAME } from "@markurtz/media-contract/records";
import { clientFromEnv, type LedgerEntry, ledgerKey, readJson } from "../shared/client.ts";
import { refuseInDev } from "../shared/dev.ts";
import { confirmed, InputError, type Job } from "../shared/job.ts";
import { pool } from "../shared/pool.ts";
import { siteDir } from "../shared/site.ts";
import { itemFileOf } from "./items.ts";
import { galleryOf } from "./links.ts";
import { dropTicked } from "../sync/ticked.ts";
import { forgetRecord, itemOf, readRecord, recordPath } from "./records.ts";

/** What taking an item away did, or with `dryRun` would do. */
export interface Removed {
  readonly path: string;
  /** The site's files deleted (a public item's), from the site's folder. */
  readonly files: readonly string[];
  /**
   * The files written by hand in a page folder that goes (its page.yaml, recipe.cook, guide.cook
   * and anything else but its record), by their names in it; none for other items.
   */
  readonly own: readonly string[];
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
    own: [],
    hosted: files.length,
    links: links.map((l) => l.id),
    removed,
  });
  if (job.dryRun === true) return result(false);
  confirmed(job, [path], true);
  // Links first, so no one opens a gallery that is half gone.
  // oxlint-disable-next-line no-await-in-loop -- one wrangler at a time
  for (const l of links) await client.kv(["put", `revoked:${l.id}`, "1"]);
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
  const mine = own !== undefined && existsSync(own) ? own : undefined;
  // A page folder goes whole, its record with it; else the record and the item's own file.
  const folder = mine?.endsWith(PAGE_NAME) ? dirname(mine) : undefined;
  const kept = recordPath(item.path);
  const goes = [
    ...(record && !(folder && kept.startsWith(folder + sep)) ? [kept] : []),
    ...(folder ? [folder] : mine ? [mine] : []),
  ];
  if (!goes.length) throw new InputError(`${item.path} has no record and no file of its own`);
  const written = folder
    ? readdirSync(folder)
        .filter((f) => f !== RECORD_NAME && !f.startsWith("."))
        .toSorted()
    : [];
  const result = (removed: boolean): Removed => ({
    path: item.path,
    files: goes.map((f) => relative(siteDir(), f) + (f === folder ? "/" : "")),
    own: written,
    hosted: record?.files.length ?? 0,
    links: [],
    removed,
  });
  if (job.dryRun === true) return result(false);
  confirmed(job, [item.path], true);
  refuseInDev(`removing ${item.path} and its record`);
  for (const f of goes) rmSync(f, { recursive: f === folder });
  // A record's own folder (a talk's or paper's page path) goes once it is empty.
  if (record && existsSync(dirname(kept)) && !readdirSync(dirname(kept)).length)
    rmdirSync(dirname(kept));
  // Nothing of it stays on this machine for a new item of the same address to take up.
  forgetRecord(item.path);
  dropTicked(item.path);
  return result(true);
};
