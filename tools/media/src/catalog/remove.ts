// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media catalog remove <item>`: takes a whole item away. It shows what goes and asks.
 *
 * - A public item loses its record and its own file in the site. Its web copies stay on the host
 *   while a release still uses them, and `media catalog clean` deletes them 30 days after the
 *   newest release stopped using them.
 * - A client gallery's links are revoked and its files deleted at once, from the private bucket.
 *
 * @module
 */

import { existsSync, rmSync } from "node:fs";
import { relative } from "node:path";
import { keys } from "@markurtz/media-contract/gallery";
import { recordFile } from "@markurtz/media-contract/records";
import { type Command, type Context } from "../shared/args.ts";
import { goAhead } from "../shared/ask.ts";
import { clientFromEnv, type LedgerEntry, ledgerKey, readJson } from "../shared/client.ts";
import { count, EXIT } from "../shared/output.ts";
import { pool } from "../shared/pool.ts";
import { siteDir } from "../shared/site.ts";
import { itemFileOf } from "./items.ts";
import { galleryOf } from "./links.ts";
import { itemOf, readRecord, recordPath } from "./records.ts";

const HINT = "media catalog remove --help";

/** Removes a client gallery: its links are revoked, then every file of it is deleted. */
const removeGallery = async (ctx: Context): Promise<number> => {
  const { output, flags } = ctx;
  const { path, id } = galleryOf(ctx.words[0], HINT);
  const client = clientFromEnv(flags["dev"] === true);
  const files = await client.storage.list(`galleries/${id}/`);
  if (!files.includes(keys.gallery(id)))
    throw new Error(`${path} has no gallery in ${client.name}`);
  const links = (await readJson<LedgerEntry[]>(client.storage, ledgerKey(id))) ?? [];
  output.line(`${path} (${client.name})`);
  output.line(`  ${count(files.length, "file")} deleted at once`);
  output.line(
    `  ${count(links.length, "client link")} revoked: ${links.map((l) => l.id).join(", ") || "none"}`,
  );
  const result = { path, files: files.length, links: links.map((l) => l.id) };
  if (!(await goAhead(ctx, `Remove ${path}? This can't be undone.`))) {
    output.summary(
      flags["dry-run"] === true ? "Dry run: nothing was removed." : "Nothing removed.",
    );
    output.result({ ...result, removed: false });
    return EXIT.ok;
  }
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
  output.summary(
    `Removed ${path}: ${count(files.length, "file")} deleted, ${count(links.length, "link")} revoked.`,
  );
  output.result({ ...result, removed: true });
  return EXIT.ok;
};

const run = async (ctx: Context): Promise<number> => {
  const { output, flags } = ctx;
  const item = itemOf(ctx.words[0], HINT);
  if (item.kind === "gallery") return removeGallery(ctx);
  const record = readRecord(item.path);
  const own = itemFileOf(item);
  const goes = [
    ...(record ? [recordPath(item.path)] : []),
    ...(own !== undefined && existsSync(own) ? [own] : []),
  ];
  if (!goes.length) throw new Error(`${item.path} has no record and no file of its own`);
  output.line(item.path);
  for (const f of goes) output.line(`  deleted  ${relative(siteDir(), f)}`);
  if (record?.files.length)
    output.line(
      `  ${count(record.files.length, "file")} stay on the host until media catalog clean, 30 days after the newest release stops using them`,
    );
  const result = { path: item.path, files: goes.map((f) => relative(siteDir(), f)) };
  if (!(await goAhead(ctx, `Remove ${item.path}?`))) {
    output.summary(
      flags["dry-run"] === true ? "Dry run: nothing was removed." : "Nothing removed.",
    );
    output.result({ ...result, removed: false });
    return EXIT.ok;
  }
  for (const f of goes) rmSync(f);
  output.summary(
    `Removed ${item.path}. Build the site to check nothing else names it, then commit.${record ? ` (${recordFile(item.path)} is gone.)` : ""}`,
  );
  output.result({ ...result, removed: true });
  return EXIT.ok;
};

export const removeCommand: Command = {
  name: "remove",
  summary: "Take a whole item away (shows what goes and asks)",
  usage: "<item>",
  flags: {},
  more: [
    "A public item's web copies stay on the host until media catalog clean deletes them,",
    "30 days after the newest release stopped using them. A client gallery's files are",
    "deleted at once and its links revoked.",
    "",
    "Examples:",
    "  media catalog remove studio/albums/old-trip",
    "  media catalog remove studio/clients/alex-and-sam",
  ],
  run,
};
