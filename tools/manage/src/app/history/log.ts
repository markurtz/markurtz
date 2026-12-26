// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Each album's history: every write the app made for it (to files, or to the cloud's record and
 * web copies) and every sync, newest first, with what an undo needs. One file per album, beside
 * the local settings and never committed (`history/<album>.jsonl`), so a folder's cache can be
 * deleted without forgetting how to undo. A write to files goes in the history of every album
 * those files go to.
 *
 * A write to files is kept as it goes too (`history/writing-<n>.json`, the undo of each file just
 * before it is written), so one that never ends, as when the app is closed mid-write, is listed in
 * History with its Undo at the next start.
 *
 * @module
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { FileEdit } from "../../meta/edit.ts";
import { InputError } from "../../shared/job.ts";
import { writeWhole } from "../../shared/yaml.ts";
import { isIn, type Local, readLocal, realOf, routesOf } from "../albums/local.ts";
import type { AlbumId, FactValue } from "../albums/types.ts";

/** One field a write set: the file, the field, and the value it wrote as text. */
export interface Wrote {
  readonly file: string;
  readonly field: string;
  readonly to: string;
}

/** What puts a cloud edit back: each cloud entry's facts as they were. */
export interface CloudUndo {
  readonly album: AlbumId;
  readonly entries: readonly {
    readonly entry: string;
    /** The facts as they were, which an undo sets again. */
    readonly set: Readonly<Record<string, FactValue>>;
    /** The facts as the edit wrote them, so an undo can mark those changed since. */
    readonly wrote?: Readonly<Record<string, FactValue>>;
  }[];
}

/** What an entry was: a write to files, a write to the cloud, or a sync (shown, never undone). */
export type EntryKind = "files" | "cloud" | "sync";

/** One write, as the history keeps it. */
export interface LogEntry {
  /** Unique across the albums: when it was written, and a number. */
  readonly id: string;
  /** When, as an ISO time. */
  readonly at: string;
  /** What it was, such as "Words for 3 pictures". */
  readonly title: string;
  /** How many files (or cloud pictures) it changed. */
  readonly files: number;
  /** A write to files when left out. */
  readonly kind?: EntryKind;
  /** The edits that put a write to files back. */
  readonly undo: readonly FileEdit[];
  /** Each field it wrote and its new value, so an undo can leave alone one changed since. */
  readonly wrote: readonly Wrote[];
  /** What puts a cloud write back. */
  readonly cloud?: CloudUndo;
  /** Whether it changed the media records too, which an undo of files doesn't put back. */
  readonly records?: true;
  /** The entry that undid it, once one has. */
  readonly undoneBy?: string;
  /** The entry this one undid, when it is an undo. */
  readonly undoes?: string;
}

/** What a new entry gives: everything but its id and time. */
export type NewEntry = Omit<LogEntry, "id" | "at">;

/** The folder the histories are kept in, beside the local settings. */
export const historyDir = (localFile: string): string => join(dirname(localFile), "history");

/** An album's history file: its id made safe as a file name. */
export const historyFile = (localFile: string, album: AlbumId): string =>
  join(historyDir(localFile), `${encodeURIComponent(album)}.jsonl`);

/**
 * The albums a file's writes belong to: every album its nearest folder of the settings is attached
 * to. None for a file in no folder of the settings. Both are compared where they really are, as a
 * write names its file with links followed and a folder may be added through a link.
 */
export const albumsOf = (local: Local, file: string): AlbumId[] => {
  const at = realOf(file);
  const nearest = Object.values(local.albums)
    .flat()
    .map((f) => f.path)
    .filter((m) => isIn(at, realOf(m)))
    // The nearest by where each folder really is: a short link to a deep folder is the deep one.
    .reduce<string | undefined>(
      (a, m) => (a === undefined || realOf(m).length > realOf(a).length ? m : a),
      undefined,
    );
  if (nearest === undefined) return [];
  return routesOf(local)(nearest).map((r) => r.item);
};

/** The entries of one history file, oldest first; a line cut short is skipped. */
const readFile = (file: string): LogEntry[] => {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .flatMap((l): LogEntry[] => {
      try {
        const e = JSON.parse(l) as Partial<LogEntry> | null;
        // Only an entry this log wrote: another file's lines in the folder are no entries.
        return typeof e?.id === "string" ? [e as LogEntry] : [];
      } catch {
        // A line cut short (the app stopped as it wrote) is skipped.
        return [];
      }
    });
};

/** Every history file there is. */
const filesOf = (localFile: string): string[] => {
  const dir = historyDir(localFile);
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".jsonl"))
        .map((f) => join(dir, f))
    : [];
};

/** One album's history, newest first. */
export const readHistory = (localFile: string, album: AlbumId): LogEntry[] =>
  readFile(historyFile(localFile, album)).toReversed();

/** Every album's history in one, each entry once, newest first. */
export const readAll = (localFile: string): LogEntry[] => {
  const seen = new Map<string, LogEntry>();
  for (const e of filesOf(localFile).flatMap(readFile)) seen.set(e.id, e);
  return [...seen.values()].toSorted((a, b) => b.id.localeCompare(a.id));
};

let count = 0;

/**
 * Keeps an entry in the history of each album given.
 *
 * @returns The entry, with its id; none when no album was given.
 */
export const logTo = (
  localFile: string,
  albums: readonly AlbumId[],
  entry: NewEntry,
  now = new Date(),
): LogEntry | undefined => {
  const own = [...new Set(albums)];
  if (!own.length) return undefined;
  count += 1;
  const at = now.toISOString();
  // The process is in the id: two launches writing in one millisecond never share one.
  const id = `${at}-${String(count).padStart(4, "0")}-${process.pid}`;
  const kept: LogEntry = { id, at, ...entry };
  mkdirSync(historyDir(localFile), { recursive: true });
  for (const album of own)
    appendFileSync(historyFile(localFile, album), `${JSON.stringify(kept)}\n`);
  return kept;
};

/**
 * Keeps a write to files in the history of every album its files go to.
 *
 * @returns The entry, with its id; none for files in no folder of the settings.
 */
export const logWrite = (
  localFile: string,
  entry: NewEntry,
  now = new Date(),
): LogEntry | undefined => {
  const local = readLocal(localFile);
  const albums = entry.undo.flatMap((e) => e.files.flatMap((f) => albumsOf(local, f)));
  return logTo(localFile, albums, entry, now);
};

/**
 * Keeps a sync, or another event that can't be undone, in an album's history: a sync of a folder
 * would call this with the album it sent to.
 */
export const logEvent = (
  localFile: string,
  album: AlbumId,
  entry: { readonly title: string; readonly files: number },
  now = new Date(),
): LogEntry | undefined =>
  logTo(localFile, [album], { ...entry, kind: "sync", undo: [], wrote: [] }, now);

/**
 * An entry that can still be undone.
 *
 * @throws InputError for one no history has, one already undone, a sync, or a write to files
 *   that changed the records too.
 */
export const undoable = (localFile: string, id: string): LogEntry => {
  const entry = readAll(localFile).find((e) => e.id === id);
  if (!entry) throw new InputError(`the history has no write ${id}`);
  if (entry.undoneBy) throw new InputError(`${entry.title} was undone already`);
  if (entry.kind === "sync")
    throw new InputError(`${entry.title} was a sync: sync again to change it`);
  if (entry.records)
    throw new InputError(
      `${entry.title} changed the media records too, so it can't be undone here: change the tags back`,
    );
  return entry;
};

/** Marks an entry undone by another, in every history that has it. */
export const markUndone = (localFile: string, id: string, by: string): void => {
  for (const file of filesOf(localFile)) {
    const entries = readFile(file);
    if (!entries.some((e) => e.id === id)) continue;
    // Written whole beside it, then moved over it: a crash leaves the old history, never half.
    writeWhole(
      file,
      `${entries.map((e) => JSON.stringify(e.id === id ? { ...e, undoneBy: by } : e)).join("\n")}\n`,
    );
  }
};

/** How an entry for a write that stopped before its last file is titled. */
export const stoppedTitle = (title: string): string => `${title} (stopped partway)`;

/** A write to files kept as it goes, until it is logged whole. */
export interface Writing {
  /** Keeps what puts a file back, before that file is written. */
  readonly add: (undo: readonly FileEdit[]) => void;
  /** The write was logged as it ended: nothing more to keep. */
  readonly drop: () => void;
  /** The write ended in a fault: what it wrote so far is listed, stopped partway. */
  readonly settle: () => LogEntry | undefined;
}

/** The writes kept as they go, by a number of their own. */
let writings = 0;

/** A write to files that never ended, as kept so far, by the process that wrote it. */
const writingFiles = (localFile: string): { file: string; pid: number }[] => {
  const dir = historyDir(localFile);
  return existsSync(dir)
    ? readdirSync(dir).flatMap((f) => {
        const pid = /^writing-(\d+)-\d+\.json$/u.exec(f)?.[1];
        return pid ? [{ file: join(dir, f), pid: Number(pid) }] : [];
      })
    : [];
};

/** Whether another copy of the tool, still running, is writing: its journal is its own. */
const runningElsewhere = (pid: number): boolean => {
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Not allowed to signal it: it is there, someone else's.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** Whether another copy of the tool, still running, is writing into files now. */
export const writingElsewhere = (localFile: string): boolean =>
  writingFiles(localFile).some(({ pid }) => runningElsewhere(pid));

/**
 * Lists one kept write in History, stopped partway, then lets the journal go. Each whole line
 * counts: a last line cut short as the app closed is the only one left out.
 */
const settleWriting = (localFile: string, file: string, now: Date): LogEntry | undefined => {
  const [head = "", ...lines] = readFileSync(file, "utf8").split("\n").filter(Boolean);
  let title = "Edits";
  try {
    title = (JSON.parse(head) as { title: string }).title;
  } catch {
    // Its title cut short: listed by a plain name.
  }
  const undo = lines.flatMap((l): FileEdit[] => {
    try {
      return JSON.parse(l) as FileEdit[];
    } catch {
      return [];
    }
  });
  const entry = undo.length
    ? logWrite(localFile, { title: stoppedTitle(title), files: undo.length, undo, wrote: [] }, now)
    : undefined;
  rmSync(file, { force: true });
  return entry;
};

/** Starts keeping a write to files as it goes: its title, then each file's undo as it comes. */
export const startWriting = (localFile: string, title: string): Writing => {
  writings += 1;
  mkdirSync(historyDir(localFile), { recursive: true });
  const file = join(historyDir(localFile), `writing-${process.pid}-${writings}.json`);
  writeFileSync(file, `${JSON.stringify({ title })}\n`);
  return {
    add: (undo) => {
      if (undo.length) appendFileSync(file, `${JSON.stringify(undo)}\n`);
    },
    drop: () => rmSync(file, { force: true }),
    settle: () => settleWriting(localFile, file, new Date()),
  };
};

/**
 * Lists in History each write to files that never ended: every file it was about to write, with
 * its Undo (a file it hadn't written yet is put back as it is, which changes nothing).
 */
export const recoverWriting = (localFile: string, now = new Date()): LogEntry[] =>
  writingFiles(localFile).flatMap(({ file, pid }) => {
    if (runningElsewhere(pid)) return [];
    const entry = settleWriting(localFile, file, now);
    return entry ? [entry] : [];
  });
