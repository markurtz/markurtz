// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * How many pictures of each album need Mark, kept beside the local settings so the album list
 * shows them after a restart and for albums not opened yet. A count is set whenever an album's
 * media is read; the list's first ask counts the rest in the background, one album at a time.
 * Dev's counts are kept apart: its galleries are other ones.
 *
 * @module
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AlbumId } from "./types.ts";

/** The counts' file, beside the local settings. */
export const attentionFile = (localFile: string): string =>
  join(dirname(localFile), "attention.json");

/** The counts kept: Production's and Dev's. */
export interface AttentionCounts {
  /** The counts for Production or for Dev, by album. */
  readonly of: (dev: boolean) => ReadonlyMap<AlbumId, number>;
  /** Keeps an album's count, on disk too when it changed. */
  readonly set: (dev: boolean, album: AlbumId, count: number) => void;
}

/** One side's counts as the file keeps them: whole numbers by album; anything else is none. */
const sideOf = (kept: unknown): Map<AlbumId, number> =>
  new Map(
    Object.entries(kept && typeof kept === "object" ? kept : {}).filter(
      (entry): entry is [AlbumId, number] =>
        Number.isInteger(entry[1]) && (entry[1] as number) >= 0,
    ),
  );

/** The counts as last kept; none when there are none yet or the file can't be read. */
export const attentionOf = (localFile: string): AttentionCounts => {
  const file = attentionFile(localFile);
  const read = (): { prod?: unknown; dev?: unknown } | null => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as { prod?: unknown; dev?: unknown } | null;
    } catch {
      // None kept yet, or a file changed by hand: the counts start again.
      return null;
    }
  };
  const kept = read();
  const sides = { prod: sideOf(kept?.prod), dev: sideOf(kept?.dev) };
  const side = (dev: boolean): Map<AlbumId, number> => (dev ? sides.dev : sides.prod);
  return {
    of: side,
    set(dev, album, count) {
      if (side(dev).get(album) === count) return;
      side(dev).set(album, count);
      mkdirSync(dirname(file), { recursive: true });
      const aside = `${file}.${process.pid}.tmp`;
      writeFileSync(
        aside,
        `${JSON.stringify({ prod: Object.fromEntries(sides.prod), dev: Object.fromEntries(sides.dev) })}\n`,
      );
      renameSync(aside, file);
    },
  };
};
