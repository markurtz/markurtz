// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Timeline files named in the local settings, read once. A Google Maps Timeline export can be
 * several hundred MB, so each file is read once into a cache beside the local settings, by its
 * size and modified time, and read from there until the file changes. The cache holds only times,
 * points and UTC offsets, and stays on this machine (it is git-ignored with the settings).
 *
 * @module
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readTrack, joinTracks, type Track } from "../../meta/timeline.ts";
import { InputError } from "../../shared/job.ts";

/** A file as the cache knows it: changed when its size or modified time does. */
interface Seen {
  readonly size: number;
  readonly mtimeMs: number;
}

/** A cached track on disk: points as [ms, lat, lon] and zones as [from, to, minutes]. */
interface Kept extends Seen {
  readonly points: readonly (readonly [number, number, number])[];
  readonly zones: readonly (readonly [number, number, number])[];
}

/** No track: nothing to place by. */
export const NO_TRACK: Track = { points: [], zones: [] };

/** A file's size and modified time, or why it can't be read. */
const seenOf = (file: string): Seen => {
  try {
    const s = statSync(file);
    return { size: s.size, mtimeMs: s.mtimeMs };
  } catch {
    throw new InputError(`can't read the Timeline file ${file}: is its drive connected?`);
  }
};

/** A track as the cache keeps it. */
const keptOf = (track: Track, seen: Seen): Kept => ({
  ...seen,
  points: track.points.map((p) => [p.at, p.lat, p.lon] as const),
  zones: track.zones.map((z) => [z.from, z.to, z.minutes] as const),
});

/** A kept track as a track. */
const trackOf = (kept: Kept): Track => ({
  points: kept.points.map(([at, lat, lon]) => ({ at, lat, lon })),
  zones: kept.zones.map(([from, to, minutes]) => ({ from, to, minutes })),
});

/** The cache of the Timeline files, kept in a folder (beside the local settings). */
export class Tracks {
  private readonly dir: string;
  private readonly held = new Map<string, Seen & { readonly track: Track }>();

  constructor(dir: string) {
    this.dir = dir;
  }

  /** Where a file's cached track is kept. */
  private keptFile(file: string): string {
    return join(this.dir, `${createHash("sha256").update(file).digest("hex").slice(0, 32)}.json`);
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
  one(file: string): Track {
    const seen = seenOf(file);
    const held = this.held.get(file);
    if (held && held.size === seen.size && held.mtimeMs === seen.mtimeMs) return held.track;
    const cached = this.fromDisk(file, seen);
    const track = cached ?? this.read(file, seen);
    this.held.set(file, { ...seen, track });
    return track;
  }

  /** Every file's tracks, as one. */
  all(files: readonly string[]): Track {
    return files.length ? joinTracks(files.map((f) => this.one(f))) : NO_TRACK;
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

  /** Reads a file whole, then keeps its track on disk (a write that fails only costs a reread). */
  private read(file: string, seen: Seen): Track {
    let track: Track;
    try {
      track = readTrack(readFileSync(file, "utf8"), file);
    } catch (error) {
      throw new InputError((error as Error).message);
    }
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
