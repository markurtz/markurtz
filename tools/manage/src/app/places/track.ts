// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Timeline files named in the local settings, read once. A Google Maps Timeline export can be
 * several hundred MB, so each file is read once, off the server's thread (so thumbnails and progress
 * keep coming), into a cache beside the local settings, by its size and modified time, and read
 * from there until the file changes. The cache holds only times, points and UTC offsets, and stays
 * on this machine (it is git-ignored with the settings).
 *
 * @module
 */

import { constants } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { joinTracks, type Track } from "../../meta/timeline.ts";
import { InputError } from "../../shared/job.ts";

/** The reader of the Timeline module, loaded in a worker thread. */
const TIMELINE = new URL("../../meta/timeline.ts", import.meta.url).href;

/** What the worker runs: read the file and its track, and send back the track or why not. */
const READER = `
const { parentPort, workerData } = require("node:worker_threads");
const { readFileSync } = require("node:fs");
import(workerData.module)
  .then(({ readTrack }) => {
    parentPort.postMessage({ track: readTrack(readFileSync(workerData.file, "utf8"), workerData.file) });
  })
  .catch((error) => parentPort.postMessage({ error: String(error.message ?? error) }));
`;

/** Reads a file's track in a worker thread. */
const readOff = (file: string): Promise<Track> =>
  new Promise((done, fail) => {
    const worker = new Worker(READER, { eval: true, workerData: { file, module: TIMELINE } });
    worker.once("message", (m: { track?: Track; error?: string }) => {
      if (m.track) done(m.track);
      else fail(new InputError(m.error as string));
    });
    // A reader that dies (out of memory on a huge file, say) is a failed read, not a crash.
    worker.once("error", (error: Error) =>
      fail(new InputError(`couldn't read the location history file ${file}: ${error.message}`)),
    );
    // Once it has answered this changes nothing; before, it says the reader stopped short.
    worker.once("exit", (code) =>
      fail(
        new InputError(
          `couldn't read the location history file ${file} (the reader stopped, ${code})`,
        ),
      ),
    );
  });

/** The most bytes of a file that can be read as text at once. */
export const MOST_BYTES = constants.MAX_STRING_LENGTH;

/** A file as the cache knows it: changed when its size or modified time does. */
interface Seen {
  readonly size: number;
  readonly mtimeMs: number;
}

/**
 * A cached track on disk: points as [ms, lat, lon] (and a Timeline visit's start, for its ends)
 * and zones as [from, to, minutes].
 */
interface Kept extends Seen {
  readonly points: readonly (readonly [number, number, number, number?])[];
  readonly zones: readonly (readonly [number, number, number])[];
}

/** No track: nothing to place by. */
export const NO_TRACK: Track = { points: [], zones: [] };

/** Whole megabytes, for a message. */
const mb = (n: number): number => Math.floor(n / 1_000_000);

/** A file's size and modified time, or why it can't be read. */
const seenOf = (file: string): Seen => {
  try {
    const s = statSync(file);
    return { size: s.size, mtimeMs: s.mtimeMs };
  } catch {
    throw new InputError(`can't read the location history file ${file}: is its drive connected?`);
  }
};

/** A track as the cache keeps it. */
const keptOf = (track: Track, seen: Seen): Kept => ({
  ...seen,
  points: track.points.map((p) =>
    p.stay === undefined
      ? ([p.at, p.lat, p.lon] as const)
      : ([p.at, p.lat, p.lon, p.stay] as const),
  ),
  zones: track.zones.map((z) => [z.from, z.to, z.minutes] as const),
});

/** A kept track as a track. */
const trackOf = (kept: Kept): Track => ({
  points: kept.points.map(([at, lat, lon, stay]) =>
    stay === undefined ? { at, lat, lon } : { at, lat, lon, stay },
  ),
  zones: kept.zones.map(([from, to, minutes]) => ({ from, to, minutes })),
});

/** The cache of the Timeline files, kept in a folder (beside the local settings). */
export class Tracks {
  private readonly dir: string;
  private readonly most: number;
  private readonly held = new Map<string, Seen & { readonly track: Track }>();
  private readonly reads = new Map<string, Promise<Track>>();

  /** @param most The largest file it reads, in bytes (as much as fits in one text). */
  constructor(dir: string, most = MOST_BYTES) {
    this.dir = dir;
    this.most = most;
  }

  /** Where a file's cached track is kept. */
  private keptFile(file: string): string {
    // The name's version moves with the kept form, so an older copy is read afresh.
    return join(
      this.dir,
      `${createHash("sha256").update(`2\0${file}`).digest("hex").slice(0, 32)}.json`,
    );
  }

  /** Whether a file is read and unchanged, so asking for it costs nothing. */
  ready(file: string): boolean {
    const held = this.held.get(file);
    try {
      const now = statSync(file);
      return held !== undefined && held.size === now.size && held.mtimeMs === now.mtimeMs;
    } catch {
      return false;
    }
  }

  /**
   * One file's track: from memory, else from the cache on disk, else read and cached.
   *
   * @throws InputError when it can't be read or is no Timeline or GPX file.
   */
  async one(file: string): Promise<Track> {
    const seen = seenOf(file);
    const held = this.held.get(file);
    if (held && held.size === seen.size && held.mtimeMs === seen.mtimeMs) return held.track;
    // A read already under way is shared, so a file is read once however often it's asked for.
    const going = this.reads.get(file);
    if (going) return going;
    const read = (async () => {
      const track = this.fromDisk(file, seen) ?? (await this.read(file, seen));
      this.held.set(file, { ...seen, track });
      return track;
    })();
    this.reads.set(file, read);
    try {
      return await read;
    } finally {
      this.reads.delete(file);
    }
  }

  /** Whether a file is being read now. */
  reading(file: string): boolean {
    return this.reads.has(file);
  }

  /** Every file's tracks, as one. */
  async all(files: readonly string[]): Promise<Track> {
    if (!files.length) return NO_TRACK;
    const tracks: Track[] = [];
    for (const f of files) {
      // oxlint-disable-next-line no-await-in-loop -- one at a time: each may be hundreds of MB
      tracks.push(await this.one(f));
    }
    return joinTracks(tracks);
  }

  /**
   * The tracks of the files that read, as one, and the problem with each that didn't; only when
   * none reads is that a problem for the caller.
   */
  async readable(
    files: readonly string[],
  ): Promise<{ track: Track; unread: readonly { file: string; problem: string }[] }> {
    const tracks: Track[] = [];
    const unread: { file: string; problem: string }[] = [];
    for (const file of files) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- one at a time: each may be hundreds of MB
        tracks.push(await this.one(file));
      } catch (error) {
        unread.push({ file, problem: (error as Error).message });
      }
    }
    if (files.length && !tracks.length) throw new Error(unread[0]?.problem);
    return { track: joinTracks(tracks), unread };
  }

  /** The track kept on disk, if it is of the file as it is now. */
  private fromDisk(file: string, seen: Seen): Track | undefined {
    try {
      const kept = JSON.parse(readFileSync(this.keptFile(file), "utf8")) as Kept;
      return kept.size === seen.size && kept.mtimeMs === seen.mtimeMs ? trackOf(kept) : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Reads a file whole, off this thread, then keeps its track on disk (a write that fails only
   * costs a reread).
   */
  private async read(file: string, seen: Seen): Promise<Track> {
    if (seen.size > this.most) {
      throw new InputError(
        `the location history file ${file} is ${mb(seen.size)} MB, more than the ${mb(this.most)} MB this app can read at once: export a shorter span, or split it`,
      );
    }
    const track = await readOff(file);
    const to = this.keptFile(file);
    try {
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(`${to}.part`, JSON.stringify(keptOf(track, seen)));
      renameSync(`${to}.part`, to);
    } catch {
      // The cache is only a cache.
    }
    return track;
  }
}

/** The one cache of each settings file's folder, shared by every route that reads a track. */
const caches = new Map<string, Tracks>();

/** The Timeline files' cache beside a local settings file, the same one for every caller. */
export const tracksBeside = (localFile: string): Tracks => {
  const dir = join(dirname(localFile), "tracks");
  let cache = caches.get(dir);
  if (!cache) {
    cache = new Tracks(dir);
    caches.set(dir, cache);
  }
  return cache;
};
