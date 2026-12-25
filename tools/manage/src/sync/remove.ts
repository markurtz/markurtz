// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Taking named files out of an item.
 *
 * @module
 */

import { fileNumber, type MediaRecord, type RecordFile } from "@markurtz/media-contract/records";
import { albumFactsFor, factNotes, writeFacts } from "../catalog/album-gear.ts";
import { dropCovers } from "../catalog/items.ts";
import { itemOf, logRun, readRecord, withRun, writeRecord } from "../catalog/records.ts";
import { byOf, confirmed, InputError, type Job } from "../shared/job.ts";
import { removePhotos, type RemoveBy } from "./gallery.ts";

/** The files the words name: by number (`3`, `03`) or by file name, in any case. */
export const named = (
  record: MediaRecord,
  words: readonly string[],
  path: string,
): RecordFile[] => {
  if (!words.length)
    throw new InputError("name the files to remove, by number or file name: nothing goes unnamed");
  const files = words.map((w) => {
    const f = /^\d+$/.test(w)
      ? record.files.find((x) => x.n === Number(w))
      : record.files.find((x) => x.name.toLowerCase() === w.toLowerCase());
    if (!f)
      throw new InputError(
        `${path} has no file ${w}: its files are ${record.files.map((x) => fileNumber(x.n)).join(" ") || "none yet"}`,
      );
    return f;
  });
  return [...new Set(files)].toSorted((a, b) => a.n - b.n);
};

/** A record without some files: its list loses them too. */
export const without = (record: MediaRecord, gone: readonly RecordFile[]): MediaRecord => {
  const out = new Set(gone.map((f) => f.n));
  const { list, ...rest } = record;
  return {
    ...rest,
    files: record.files.filter((f) => !out.has(f.n)),
    ...(list === undefined ? {} : { list: list.filter((n) => !out.has(n)) }),
  };
};

/** Files taken out of an item, or with `dryRun` to be. */
export interface FilesRemoved {
  readonly path: string;
  /** The files, by number (an item's) or by name (a gallery's). */
  readonly removed: readonly (number | string)[];
  /** The album's camera and lenses facts the removal changes. */
  readonly albumFacts: Readonly<Record<string, string>>;
  readonly written: boolean;
}

/**
 * Takes named files out of an item, by number or file name: nothing goes unnamed. Their numbers
 * are never given out again, and their web copies stay on the host until a clean-up deletes them,
 * once no release uses them. A client gallery's photos are named by file name, and their files
 * are deleted at once. With `by` "entry", the words are the cloud's own: an item file's number, a
 * gallery photo's id. It runs only when `job.confirm` lists what its preview removes: the files'
 * numbers (a gallery's file names, or its photo ids by entry).
 *
 * @throws InputError for an item with no record, or a file it lacks.
 */
export const removeFiles = async (
  path: string,
  names: readonly string[],
  job: Job = {},
  by: RemoveBy = "name",
): Promise<FilesRemoved> => {
  const item = itemOf(path);
  if (item.kind === "gallery") {
    const gone = await removePhotos(item.path, names, job, by);
    return { path: item.path, removed: gone.removed, albumFacts: {}, written: gone.written };
  }
  const record = readRecord(item.path);
  if (!record) throw new InputError(`${item.path} has no record, so it has no files to remove`);
  const wrong = by === "entry" ? names.find((w) => !/^\d+$/.test(w)) : undefined;
  if (wrong !== undefined) throw new InputError(`${item.path}: ${wrong} isn't a file number`);
  const gone = named(record, names, item.path);
  const kept = without(record, gone);
  const facts = item.kind === "album" ? albumFactsFor(item.path, kept.files) : undefined;
  const result = (written: boolean): FilesRemoved => ({
    path: item.path,
    removed: gone.map((f) => f.n),
    albumFacts: facts?.changed ?? {},
    written,
  });
  if (job.dryRun === true) return result(false);
  confirmed(
    job,
    gone.map((f) => String(f.n)),
    true,
  );
  job.begin?.();
  const ran = withRun(kept, byOf(job, "remove"), factNotes(facts), undefined, {
    removed: gone.length,
  });
  // The record first: a write that is refused (in Dev, or a record that fails its check) leaves
  // the page as it was.
  writeRecord(item.path, ran);
  writeFacts(facts);
  dropCovers(
    item,
    gone.map((f) => f.n),
  );
  // The run in full, each file it took out with it, is kept on this machine, not in the record.
  logRun(item.path, {
    ...(ran.runs[0] as (typeof ran.runs)[0]),
    files: Object.fromEntries(gone.map((f) => [fileNumber(f.n), "removed" as const])),
  });
  return result(true);
};
