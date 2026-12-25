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

/**
 * Writes what a look showed. The edits written wait no more; of each that failed, its files stay
 * held.
 *
 * @returns The files exiftool couldn't write; none when every edit went in.
 * @throws Error when a write route refuses, with the edits not yet written still held.
 */
export const writeLooked = async (w: Waiting): Promise<WriteAnswer["failed"]> => {
  let left: readonly Held[] = w.held;
  const held = (now: readonly Held[]): void => keep(w.album, (k) => ({ ...k, held: now }));
  let failed: WriteAnswer["failed"] = [];
  if (w.files) {
    const answer = await media<WriteAnswer>(`/previews/${w.files.id}/write`, {});
    ({ failed } = answer);
    // What went into the files waits no more, whatever happens on the site next.
    left = heldAfter(left, new Set(failed.map((f) => f.file)), false);
    held(left);
  }
  if (w.cloud) {
    await media<unknown>(`/cloud-edit/${w.cloud.id}/run`, {});
    left = heldAfter(left, new Set(left.flatMap((h) => h.edit.files)), true);
  }
  // An edit made on the site leaves its waiting list once its files hold it.
  const still = new Set(left.flatMap((h) => (h.waiting ? [h.waiting] : [])));
  await dropWaiting(
    w.album,
    w.held.filter((h) => !h.waiting || !still.has(h.waiting)),
  );
  held(left);
  return failed;
};
