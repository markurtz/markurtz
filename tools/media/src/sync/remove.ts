// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media sync remove <item> <numbers or file names…>`: takes files out of an item, naming each
 * one. It shows them and asks. Their numbers are never given out again, and their web copies stay
 * on the host until `media catalog clean` deletes them, once no release uses them.
 *
 * @module
 */

import { fileNumber, type MediaRecord, type RecordFile } from "@markurtz/media-contract/records";
import { albumFactsFor, factNotes, showFacts, writeFacts } from "../catalog/album-gear.ts";
import { itemOf, readRecord, withRun, writeRecord } from "../catalog/records.ts";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { goAhead } from "../shared/ask.ts";
import { clientFromEnv } from "../shared/client.ts";
import { count, EXIT } from "../shared/output.ts";
import { removePhotos } from "./gallery.ts";

const HINT = "media sync remove --help";

/** The files the words name: by number (`3`, `03`) or by file name, in any case. */
export const named = (
  record: MediaRecord,
  words: readonly string[],
  path: string,
): RecordFile[] => {
  if (!words.length)
    throw new UsageError(
      "name the files to remove, by number or file name: nothing goes unnamed",
      HINT,
    );
  const files = words.map((w) => {
    const f = /^\d+$/.test(w)
      ? record.files.find((x) => x.n === Number(w))
      : record.files.find((x) => x.name.toLowerCase() === w.toLowerCase());
    if (!f)
      throw new UsageError(
        `${path} has no file ${w}: its files are ${record.files.map((x) => fileNumber(x.n)).join(" ") || "none yet"}`,
        HINT,
      );
    return f;
  });
  return [...new Set(files)].toSorted((a, b) => a.n - b.n);
};

/** A record without some files: its cover and list lose them too. */
export const without = (record: MediaRecord, gone: readonly RecordFile[]): MediaRecord => {
  const out = new Set(gone.map((f) => f.n));
  const { cover, list, ...rest } = record;
  return {
    ...rest,
    files: record.files.filter((f) => !out.has(f.n)),
    ...(cover === undefined || out.has(cover) ? {} : { cover }),
    ...(list === undefined ? {} : { list: list.filter((n) => !out.has(n)) }),
  };
};

const run = async (ctx: Context): Promise<number> => {
  const { output, words } = ctx;
  const [word, ...rest] = words;
  const item = itemOf(word, HINT);
  if (item.kind === "gallery") {
    const gone = await removePhotos(ctx, clientFromEnv(ctx.flags["dev"] === true), item.path, rest);
    output.summary(
      gone
        ? `Removed ${count(gone.length, "photo")} from ${item.path}; their files are deleted. Make the zip again with a sync of the folder.`
        : ctx.flags["dry-run"] === true
          ? "Dry run: nothing was removed."
          : "Nothing removed.",
    );
    output.result({
      path: item.path,
      removed: gone?.map((p) => p.file) ?? [],
      written: Boolean(gone),
    });
    return EXIT.ok;
  }
  const record = readRecord(item.path);
  if (!record) throw new Error(`${item.path} has no record, so it has no files to remove`);
  const gone = named(record, rest, item.path);
  for (const f of gone) output.line(`  removed  ${fileNumber(f.n)}  ${f.name}`);
  const kept = without(record, gone);
  const facts = item.kind === "album" ? albumFactsFor(item.path, kept.files, gone) : undefined;
  if (facts) showFacts(ctx, facts);
  const result = {
    path: item.path,
    removed: gone.map((f) => f.n),
    albumFacts: facts?.changed ?? {},
  };
  if (!(await goAhead(ctx, `Remove ${count(gone.length, "file")} from ${item.path}?`))) {
    output.summary(
      ctx.flags["dry-run"] === true ? "Dry run: nothing was removed." : "Nothing removed.",
    );
    output.result({ ...result, written: false });
    return EXIT.ok;
  }
  writeFacts(facts);
  const ran = withRun(kept, ctx.line ?? "media sync remove", factNotes(facts));
  const [latest, ...older] = ran.runs;
  writeRecord(item.path, {
    ...ran,
    runs: [
      {
        ...(latest as (typeof ran.runs)[0]),
        counts: { removed: gone.length },
        files: Object.fromEntries(gone.map((f) => [fileNumber(f.n), "removed" as const])),
      },
      ...older,
    ],
  });
  output.summary(
    `Removed ${count(gone.length, "file")} from ${item.path}. Commit its record; the web copies stay on the host until media catalog clean.`,
  );
  output.result({ ...result, written: true });
  return EXIT.ok;
};

export const removeCommand: Command = {
  name: "remove",
  summary: "Take named files out of an item (shows them and asks)",
  usage: "<item> <numbers or file names…>",
  flags: {},
  more: [
    "A client gallery's photos are named by file name, and their files are deleted at once.",
    "",
    "Examples:",
    "  media sync remove studio/albums/antarctica 03 IMG_0412.jpg",
    "  media sync remove studio/clients/alex-and-sam DSC_0101.jpg",
  ],
  run,
};
