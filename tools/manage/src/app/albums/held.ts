// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture edits a page's workspace holds for Publish, kept on this machine beside the local
 * settings (`held/<album>.json`, never committed), so a closed tab, a crash or a second tab loses
 * none of them: the edits waiting, and those its web copies carry. Publish and Discard empty it.
 * Each write names the version it was made over, so two tabs never write over each other: the
 * later one is refused, reads the machine's, and joins its own changes to them.
 *
 * @module
 */

import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { FileEdit } from "../../meta/edit.ts";
import { type Fact, FACT_NAMES } from "../../meta/facts.ts";
import type { AlbumId } from "./types.ts";

/** What a page's workspace holds: its edits waiting, and those its web copies carry. */
export interface HeldEdits {
  readonly held: readonly unknown[];
  readonly carried: readonly unknown[];
  /** Which write left them: none when nothing is held. */
  readonly version: string;
}

/**
 * A held edit's own part, as a sync lays it over its files' facts: the files, the facts set and
 * cleared, the tags added and taken away. What else the page keeps with it passes unread.
 */
export const heldEditSchema = z.looseObject({
  files: z.array(z.string()),
  set: z.partialRecord(z.enum(FACT_NAMES as [Fact, ...Fact[]]), z.string()).optional(),
  clear: z.array(z.enum(FACT_NAMES as [Fact, ...Fact[]])).optional(),
  add: z.array(z.string()).optional(),
  remove: z.array(z.string()).optional(),
});

/** Nothing held. */
const NONE: HeldEdits = { held: [], carried: [], version: "" };

/** The folder the held edits are kept in, beside the local settings. */
export const heldDir = (localFile: string): string => join(dirname(localFile), "held");

/** A page's held edits' file: its album made safe as a file name. */
const heldFile = (localFile: string, album: AlbumId): string =>
  join(heldDir(localFile), `${encodeURIComponent(album)}.json`);

/** A page's held edits, or none when it has none or they can't be read. */
export const readHeld = (localFile: string, album: AlbumId): HeldEdits => {
  const file = heldFile(localFile, album);
  if (!existsSync(file)) return NONE;
  try {
    const got = JSON.parse(readFileSync(file, "utf8")) as Partial<HeldEdits> | null;
    return {
      held: Array.isArray(got?.held) ? got.held : [],
      carried: Array.isArray(got?.carried) ? got.carried : [],
      version: typeof got?.version === "string" ? got.version : "old",
    };
  } catch {
    return NONE;
  }
};

/** A write's answer: kept, at its new version, or refused as made over an older one. */
export type HeldWrite =
  | { readonly kept: true; readonly version: string }
  | { readonly kept: false; readonly now: HeldEdits };

/**
 * Keeps a page's held edits whole (written aside, then moved in place); none removes the file.
 * Refused, changing nothing, unless the edits kept now are the `over` version they were made on.
 */
export const writeHeld = (
  localFile: string,
  album: AlbumId,
  edits: Pick<HeldEdits, "held" | "carried">,
  over: string,
): HeldWrite => {
  const now = readHeld(localFile, album);
  if (now.version !== over) return { kept: false, now };
  const file = heldFile(localFile, album);
  if (!edits.held.length && !edits.carried.length) {
    rmSync(file, { force: true });
    return { kept: true, version: "" };
  }
  mkdirSync(heldDir(localFile), { recursive: true });
  const version = randomUUID();
  const aside = `${file}.${process.pid}.tmp`;
  writeFileSync(
    aside,
    `${JSON.stringify({ held: edits.held, carried: edits.carried, version })}\n`,
  );
  renameSync(aside, file);
  return { kept: true, version };
};

/** Moves a page's held edits with the page, when its address changes. */
export const moveHeld = (localFile: string, from: AlbumId, to: AlbumId): void => {
  const was = heldFile(localFile, from);
  if (existsSync(was)) renameSync(was, heldFile(localFile, to));
};

/** Forgets a page's held edits, when the page is deleted. */
export const dropHeld = (localFile: string, album: AlbumId): void =>
  rmSync(heldFile(localFile, album), { force: true });

/** The edits of files among some held for Publish, as a sync or a read lays them over the files' facts. */
export const heldEditsOf = (kept: readonly unknown[]): FileEdit[] =>
  kept.flatMap((h) => {
    const edit = heldEditSchema.safeParse((h as { edit?: unknown } | null)?.edit);
    // One that isn't an edit (a file changed by hand, or left by an older version) is passed
    // over, so the album still opens and still syncs.
    if (!edit.success || !edit.data.files.length) return [];
    const { files, set, clear, add, remove } = edit.data;
    return [
      {
        files,
        ...(set ? { set } : {}),
        ...(clear ? { clear } : {}),
        ...(add ? { add } : {}),
        ...(remove ? { remove } : {}),
      } as FileEdit,
    ];
  });
/**
 * How many edits each page holds, for every page that holds any: Changes counts them on the page's
 * card whether or not its workspace was opened in this tab.
 */
export const heldCounts = (localFile: string): Record<AlbumId, number> => {
  const dir = heldDir(localFile);
  if (!existsSync(dir)) return {};
  const counts: Record<AlbumId, number> = {};
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    let album: AlbumId;
    try {
      album = decodeURIComponent(name.slice(0, -".json".length)) as AlbumId;
    } catch {
      continue;
    }
    const n = readHeld(localFile, album).held.length;
    if (n > 0) counts[album] = n;
  }
  return counts;
};
