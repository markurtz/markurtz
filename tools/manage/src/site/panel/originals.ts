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
  cloudChanges,
  type CloudPreviewed,
  dropWaiting,
  type Held,
  heldAfter,
  heldFor,
  keep,
  loadHeld,
  media,
  type Previewed,
  type WriteAnswer,
} from "./pictures/model.ts";
import { PICTURE_WORDS } from "./words.ts";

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

/** Each edit's files alone, as the media routes take them. */
const fileEdits = (held: readonly Held[]) =>
  held.flatMap(({ edit }) => {
    const { files, set, clear, add, remove } = edit;
    return files.length
      ? [
          {
            files,
            ...(set ? { set } : {}),
            ...(clear ? { clear } : {}),
            ...(add ? { add } : {}),
            ...(remove ? { remove } : {}),
          },
        ]
      : [];
  });

/**
 * Looks at what a page's held edits would write, as this machine keeps them now.
 *
 * @throws Error when the edits can't be previewed, with the tool's reason.
 */
export const lookAt = async (folder: string): Promise<Waiting> => {
  const album = albumOf(folder);
  await loadHeld(album);
  const held = heldFor(album);
  const edits = fileEdits(held);
  const changes = cloudChanges(held);
  const title = held.length === 1 ? (held[0] as Held).title : PICTURE_WORDS.editsOf(held.length);
  const [files, cloud] = await Promise.all([
    edits.length ? media<Previewed>("/edits", { title, edits }) : undefined,
    changes.length ? media<CloudPreviewed>("/cloud-edit/preview", { album, changes }) : undefined,
  ]);
  return { folder, album, held, ...(files ? { files } : {}), ...(cloud ? { cloud } : {}) };
};

/** What a write of a look couldn't do: the photo files, by name, and what the site said of its own. */
export interface Unwritten {
  readonly files: readonly string[];
  readonly site: readonly string[];
}

/** What tells two held edits apart. */
const keyOf = (h: Held): string => JSON.stringify(h);

/**
 * Writes what a look showed. Only the edits looked at are written, so only those leave the
 * album's list: one that joined it since (from another window, or made on the site) stays, and
 * of each that failed, its files stay held.
 *
 * @returns What couldn't be written; nothing in it when every edit went in.
 * @throws Error when a write route refuses, with the edits not yet written still held.
 */
export const writeLooked = async (w: Waiting): Promise<Unwritten> => {
  let mine: readonly Held[] = w.held;
  /** Takes the edits written off the list as it is now, leaving what is left of them. */
  const took = (left: readonly Held[]): void => {
    const gone = new Set(mine.map(keyOf));
    keep(w.album, (k) => ({ ...k, held: [...left, ...k.held.filter((h) => !gone.has(keyOf(h)))] }));
    mine = left;
  };
  let files: readonly string[] = [];
  let site: readonly string[] = [];
  if (w.files) {
    const { failed } = await media<WriteAnswer>(`/previews/${w.files.id}/write`, {});
    files = failed.map((f) => f.file.split("/").at(-1) as string);
    // What went into the files waits no more, whatever happens on the site next: it comes off
    // here and off the site's waiting list at once, so a later failure can't bring it back.
    const before = mine;
    took(heldAfter(mine, new Set(failed.map((f) => f.file)), false));
    const still = new Set(mine.flatMap((h) => (h.waiting ? [h.waiting] : [])));
    await dropWaiting(
      w.album,
      before.filter((h) => h.waiting && !still.has(h.waiting)),
    );
  }
  if (w.cloud) {
    const ran = await media<{ failed?: readonly string[] }>(`/cloud-edit/${w.cloud.id}/run`, {});
    site = ran.failed ?? [];
    // Each edit left waits for its files alone: those are all that failed.
    took(heldAfter(mine, new Set(mine.flatMap((h) => h.edit.files)), true));
  }
  return { files, site };
};
