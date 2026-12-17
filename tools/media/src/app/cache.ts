// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's cache, kept in each folder it reads (`.media-cache/`, which every job skips as a hidden
 * folder): what exiftool and ffprobe said of each file, by the file's size and time, in a SQLite
 * database, and the thumbnails beside it. A file that changes is read again; deleting the folder
 * loses nothing but time.
 *
 * The cache sits under the shared readers as an exiftool that answers from it, so the app reads
 * files with the same code every job does.
 *
 * @module
 */

import { mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { kindOf } from "../meta/files.ts";
import { ExifTools } from "../shared/exiftool.ts";

/** The cache's folder, in each folder the app reads. */
export const CACHE_DIR = ".media-cache";

/** What makes a file's answers current: its size and when it last changed. */
export interface Stamp {
  readonly size: number;
  readonly mtime: number;
}

/** A file's stamp, or undefined when it is gone. */
export const stampOf = (file: string): Stamp | undefined => {
  const s = statSync(file, { throwIfNoEntry: false });
  return s?.isFile() ? { size: s.size, mtime: s.mtimeMs } : undefined;
};

/** One folder's cache. */
export class FolderCache {
  readonly dir: string;
  private readonly db: DatabaseSync;

  constructor(folder: string) {
    this.dir = join(folder, CACHE_DIR);
    mkdirSync(join(this.dir, "thumbs"), { recursive: true });
    // A second launch, or a test, may read the same folder: it waits for the other's write.
    this.db = new DatabaseSync(join(this.dir, "index.sqlite"), { timeout: 2000 });
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS answers (file TEXT, ask TEXT, size INTEGER, mtime REAL, answer TEXT, PRIMARY KEY (file, ask))",
    );
  }

  /** What a question about a file was answered, while the file is unchanged; else undefined. */
  get(file: string, ask: string, stamp: Stamp): unknown {
    const hit = this.db
      .prepare("SELECT answer FROM answers WHERE file = ? AND ask = ? AND size = ? AND mtime = ?")
      .get(file, ask, stamp.size, stamp.mtime) as { answer: string } | undefined;
    return hit === undefined ? undefined : JSON.parse(hit.answer);
  }

  /** Keeps a file's answer to a question. */
  put(file: string, ask: string, stamp: Stamp, answer: unknown): void {
    this.db
      .prepare("INSERT OR REPLACE INTO answers VALUES (?, ?, ?, ?, ?)")
      .run(file, ask, stamp.size, stamp.mtime, JSON.stringify(answer));
  }

  close(): void {
    this.db.close();
  }
}

/** The caches of every folder the app has read, opened once each. */
export class Caches {
  private readonly open = new Map<string, FolderCache>();

  /** The cache of a file's folder. */
  of(file: string): FolderCache {
    const folder = dirname(file);
    let cache = this.open.get(folder);
    if (!cache) {
      cache = new FolderCache(folder);
      this.open.set(folder, cache);
    }
    return cache;
  }

  /**
   * A file's answer to a question, asked only when the cache has none for the file as it is now.
   * A file that is gone is asked every time.
   */
  async answer<T>(file: string, ask: string, work: () => Promise<T>): Promise<T> {
    const stamp = stampOf(file);
    if (!stamp) return work();
    const cache = this.of(file);
    const hit = cache.get(file, ask, stamp);
    if (hit !== undefined) return hit as T;
    const answer = await work();
    cache.put(file, ask, stamp, answer);
    return answer;
  }

  close(): void {
    for (const cache of this.open.values()) cache.close();
    this.open.clear();
  }
}

/** A row of exiftool's JSON. */
type Row = Readonly<Record<string, unknown>>;

/**
 * A few exiftools that answer `-j` questions from the caches. The files of a question are its
 * arguments that are pictures, films, PDFs or sidecars on disk (the jobs pass absolute paths); the
 * rest is the question, so a scratch file a job asks through (the gazetteer's) is never cached. A
 * file exiftool says nothing of is remembered as saying nothing.
 */
export class CachedExifTool extends ExifTools {
  private readonly caches: Caches;

  /** @param count How many exiftools read side by side. */
  constructor(caches: Caches, bin?: string, count?: number) {
    super(bin, count);
    this.caches = caches;
  }

  override async json<T>(args: readonly string[]): Promise<T[]> {
    const stamps = new Map<string, Stamp>();
    for (const a of args) {
      const s = a.startsWith("/") && kindOf(a) !== "other" ? stampOf(a) : undefined;
      if (s) stamps.set(a, s);
    }
    if (!stamps.size) return super.json<T>(args);
    const ask = args.filter((a) => !stamps.has(a)).join("\n");
    const rows: Row[] = [];
    const misses: string[] = [];
    for (const [file, stamp] of stamps) {
      const hit = this.caches.of(file).get(file, ask, stamp) as Row | null | undefined;
      if (hit === undefined) misses.push(file);
      else if (hit) rows.push(hit);
    }
    if (misses.length) {
      const got = await super.json<Row>([...args.filter((a) => !stamps.has(a)), ...misses]);
      const bySource = new Map(got.map((r) => [String(r["SourceFile"]), r]));
      for (const file of misses) {
        const row = bySource.get(file);
        this.caches.of(file).put(file, ask, stamps.get(file) as Stamp, row ?? null);
        if (row) rows.push(row);
      }
    }
    return rows as T[];
  }
}
