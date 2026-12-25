// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture edits a page holds, written into its photo files as Publish starts: looked at
 * first, so the screen lists the files before anything is written, then written by the same
 * routes Save originals uses, so each write has its line in History with Undo. What a write
 * couldn't write stays held.
 *
 * @module
 */

import {
  albumOf,
  type CloudPreviewed,
  type Held,
  heldFor,
  keep,
  loadHeld,
  type Previewed,
  previewHeld,
  writeHeld,
} from "./pictures/model.ts";

/** A page's held edits, looked at: what they write into which files, and on the site. */
export interface Waiting {
  /** The page's folder ("" for Home). */
  readonly folder: string;
  readonly album: string;
  readonly held: readonly Held[];
  readonly files?: Previewed;
  readonly cloud?: CloudPreviewed;
}

/** The photo files a look names, each once, by its name alone. */
export const filesOf = (w: Waiting): string[] => [
  ...new Set((w.files?.changes ?? []).map((c) => c.file.split("/").at(-1) as string)),
];

/**
 * Looks at what a page's held edits would write, as this machine keeps them now.
 *
 * @throws Error when the edits can't be previewed, with the tool's reason.
 */
export const lookAt = async (folder: string): Promise<Waiting> => {
  const album = albumOf(folder);
  await loadHeld(album);
  const held = heldFor(album);
  const shown = await previewHeld(album, held);
  return { folder, album, held, ...shown };
};

/** What a write of a look couldn't do: the photo files, by name, and what the site said of its own. */
export interface Unwritten {
  readonly files: readonly string[];
  readonly site: readonly string[];
}

/**
 * Writes what a look showed. Only the edits looked at are written, so only those leave the
 * album's list: one that joined it since (from another window, or made on the site) stays, and
 * of each that failed, its files stay held.
 *
 * @returns What couldn't be written; nothing in it when every edit went in.
 * @throws Error when a write route refuses, with the edits not yet written still held.
 */
export const writeLooked = async (w: Waiting): Promise<Unwritten> => {
  const { answer, site } = await writeHeld(w.album, w, w.held, (change) =>
    keep(w.album, (k) => ({ ...k, held: change(k.held) })),
  );
  return { files: answer.failed.map((f) => f.file.split("/").at(-1) as string), site };
};
