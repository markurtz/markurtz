// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's job log: each write it made to files, with every field's old value, so it can be
 * undone. Each entry is kept in the cache of the library folder its first file is in
 * (`.media-cache/log.jsonl`), so deleting that cache also forgets how to undo those writes.
 *
 * @module
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, sep } from "node:path";
import type { FileEdit } from "../meta/edit.ts";
import { InputError } from "../shared/job.ts";
import { CACHE_DIR } from "./cache.ts";

/** The log's file name, in each library folder's cache. */
export const LOG_FILE = "log.jsonl";

/** One field a write set: the file, the field, and the value it wrote as text. */
export interface Wrote {
  readonly file: string;
  readonly field: string;
  readonly to: string;
}

/** One write, as the log keeps it. */
export interface LogEntry {
  /** Unique across the library: when it was written, and a number. */
  readonly id: string;
  /** When, as an ISO time. */
  readonly at: string;
  /** What it was, such as "Words for 3 pictures". */
  readonly title: string;
  /** How many files it changed. */
  readonly files: number;
  /** The edits that put it back. */
  readonly undo: readonly FileEdit[];
  /** Each field it wrote and its new value, so an undo can leave alone one changed since. */
  readonly wrote: readonly Wrote[];
  /** Whether it changed the media records too, which an undo here doesn't put back. */
  readonly records?: true;
  /** The entry that undid it, once one has. */
  readonly undoneBy?: string;
  /** The entry this one undid, when it is an undo. */
  readonly undoes?: string;
}

/** The library folder a file is in, if any. */
const rootOf = (folders: readonly string[], file: string): string | undefined =>
  folders.find((f) => file === f || file.startsWith(f + sep));

/** A library folder's log file. */
const fileOf = (folder: string): string => join(folder, CACHE_DIR, LOG_FILE);

/** The entries of one folder's log, oldest first. */
const readOne = (folder: string): LogEntry[] => {
  const file = fileOf(folder);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .flatMap((l): LogEntry[] => {
      try {
        return [JSON.parse(l) as LogEntry];
      } catch {
        // A line cut short (the app stopped as it wrote) is skipped.
        return [];
      }
    });
};

/** The library's log, newest first. */
export const readLog = (folders: readonly string[]): LogEntry[] =>
  folders.flatMap(readOne).toSorted((a, b) => b.id.localeCompare(a.id));

let count = 0;

/**
 * Keeps a write in the log of the library folder its first file is in.
 *
 * @returns The entry, with its id.
 */
export const logWrite = (
  folders: readonly string[],
  entry: Omit<LogEntry, "id" | "at">,
  now = new Date(),
): LogEntry | undefined => {
  const first = entry.undo[0]?.files[0];
  const root = first === undefined ? undefined : rootOf(folders, first);
  if (root === undefined) return undefined;
  count += 1;
  const at = now.toISOString();
  const kept: LogEntry = { id: `${at}-${String(count).padStart(4, "0")}`, at, ...entry };
  mkdirSync(join(root, CACHE_DIR), { recursive: true });
  appendFileSync(fileOf(root), `${JSON.stringify(kept)}\n`);
  return kept;
};

/**
 * An entry that can still be undone.
 *
 * @throws InputError for one the log lacks, or one already undone.
 */
export const undoable = (folders: readonly string[], id: string): LogEntry => {
  const entry = readLog(folders).find((e) => e.id === id);
  if (!entry) throw new InputError(`the log has no write ${id}`);
  if (entry.undoneBy) throw new InputError(`${entry.title} was undone already`);
  if (entry.records)
    throw new InputError(
      `${entry.title} changed the media records too, so it can't be undone here: change the tags back`,
    );
  return entry;
};

/** Marks an entry undone by another. */
export const markUndone = (folders: readonly string[], id: string, by: string): void => {
  for (const folder of folders) {
    const entries = readOne(folder);
    if (!entries.some((e) => e.id === id)) continue;
    // Written beside it, then moved over it: a crash leaves the old log, never half of one.
    const next = `${fileOf(folder)}.next`;
    writeFileSync(
      next,
      entries.map((e) => JSON.stringify(e.id === id ? { ...e, undoneBy: by } : e)).join("\n") +
        "\n",
    );
    renameSync(next, fileOf(folder));
  }
};
