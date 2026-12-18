// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Making, renaming, switching and deleting albums, and what each does to the local settings: a
 * new album takes its folders (out of Local only, when they were there), a renamed one keeps
 * them under its new address, and a deleted one lets them go back to Local only, so no folder is
 * lost from the app.
 *
 * @module
 */

import { statSync } from "node:fs";
import { itemOf } from "../../catalog/records.ts";
import { type Made, newItem, slugOf } from "../../catalog/new.ts";
import { removeItem } from "../../catalog/remove.ts";
import { type Changed, setItem, switchItem } from "../../catalog/set.ts";
import { InputError, type Job } from "../../shared/job.ts";
import { type Attached, checkLocal, type Local, readLocal, writeLocal } from "../albums/local.ts";
import type { AlbumId } from "../albums/types.ts";

/** A folder as a new album or Add folder gives it: its path, and its own rule if any. */
export interface FolderAsked {
  readonly path: string;
  readonly select?: string | undefined;
}

/** Settings with folders attached to an album; a folder that was Local only no longer is. */
export const attachTo = (local: Local, album: AlbumId, folders: readonly FolderAsked[]): Local => {
  const own: Attached[] = [...(local.albums[album] ?? [])];
  for (const f of folders)
    if (!own.some((o) => o.path === f.path))
      own.push({ path: f.path, skip: [], ...(f.select ? { select: f.select } : {}) });
  const paths = new Set(folders.map((f) => f.path));
  return {
    ...local,
    albums: { ...local.albums, [album]: own },
    loose: local.loose.filter((l) => !paths.has(l)),
  };
};

/** Settings with an album's folders kept under its new address. */
export const renamedIn = (local: Local, from: AlbumId, to: AlbumId): Local => {
  const { [from]: own, ...rest } = local.albums;
  return own ? { ...local, albums: { ...rest, [to]: own } } : local;
};

/**
 * Settings without an album: its folders that no other album has go back to Local only. A Local
 * only folder is simply forgotten (nothing on disk changes).
 */
export const forgotten = (local: Local, album: AlbumId): Local => {
  if (album.startsWith("/")) return { ...local, loose: local.loose.filter((l) => l !== album) };
  const { [album]: own = [], ...rest } = local.albums;
  const still = new Set(Object.values(rest).flatMap((fs) => fs.map((f) => f.path)));
  const freed = own.map((f) => f.path).filter((p) => !still.has(p) && !local.loose.includes(p));
  return { ...local, albums: rest, loose: [...local.loose, ...freed] };
};

/**
 * The settings with folders attached to a new album, checked as a write would check them, but
 * nothing written.
 *
 * @throws InputError for a bad rule, or a folder that isn't there.
 */
const attachable = (local: Local, album: AlbumId, folders: readonly FolderAsked[]): Local => {
  const next = checkLocal(attachTo(local, album, folders));
  for (const f of folders)
    if (!statSync(f.path, { throwIfNoEntry: false })?.isDirectory())
      throw new InputError(`${f.path}: no such folder`);
  return next;
};

/** A new album as the page asks for it. */
export interface NewAlbum {
  /** An item kind, or `gallery` for a client gallery. */
  readonly kind: string;
  readonly title: string;
  /** Its short name; from the title otherwise. */
  readonly name?: string | undefined;
  /** Start off the site; every new album does unless told. */
  readonly draft?: boolean | undefined;
  readonly folders?: readonly FolderAsked[] | undefined;
}

/** A new album, made or to be: its address, and what it starts with. */
export interface MadeAlbum {
  readonly path: string;
  readonly kind: string;
  readonly draft: boolean;
  readonly folders: readonly string[];
  /** The item made, for anything but a client gallery (which the first Sync makes). */
  readonly made?: Made;
}

/**
 * Makes an album: an item's record (and own file, for an album or project), or for a client
 * gallery only its place in the settings, as its first Sync makes it in the bucket. Then its
 * folders are attached.
 *
 * The settings change is checked before anything is made, in the preview too, so a bad rule or
 * a folder that has gone never leaves a record with no folders.
 *
 * @param galleries The client galleries the bucket has now, so a name isn't taken twice.
 * @throws InputError for an album that can't be made as asked, or a client gallery with no folder.
 */
export const newAlbum = async (
  asked: NewAlbum,
  localFile: string,
  galleries: readonly string[],
  job: Job = {},
): Promise<MadeAlbum> => {
  const title = asked.title.trim();
  if (!title) throw new InputError("give the new album a title");
  const folders = asked.folders ?? [];
  const local = readLocal(localFile);
  let path: string;
  let made: Made | undefined;
  let next: Local;
  if (asked.kind === "gallery") {
    const slug = asked.name?.trim() || slugOf(title);
    path = itemOf(`studio/clients/${slug}`).path;
    if (galleries.includes(slug) || local.albums[path])
      throw new InputError(`${path} is taken: give it another name`);
    if (!folders.length)
      throw new InputError(
        "a client gallery is made from a folder: add the folder its photos are in",
      );
    next = attachable(local, path, folders);
  } else {
    const item = {
      kind: asked.kind,
      title,
      draft: asked.draft !== false,
      ...(asked.name?.trim() ? { name: asked.name.trim() } : {}),
      ...(folders[0] ? { from: folders[0].path } : {}),
    };
    made = await newItem(item, { ...job, dryRun: true });
    path = made.path;
    next = attachable(local, path, folders);
    if (job.dryRun !== true) made = await newItem(item, job);
  }
  if (job.dryRun !== true && folders.length) writeLocal(next, undefined, localFile);
  return {
    path,
    kind: asked.kind,
    draft: asked.kind !== "gallery" && asked.draft !== false,
    folders: folders.map((f) => f.path),
    ...(made ? { made } : {}),
  };
};

/**
 * Renames an album: its title, and before any file of it goes up, its short name (and with it
 * its address), keeping its folders.
 *
 * @throws InputError for a client gallery (its name is its address in the bucket), or a change
 *   the item can't take.
 */
export const renameAlbum = (
  id: AlbumId,
  asked: { readonly title?: string | undefined; readonly name?: string | undefined },
  localFile: string,
  job: Job = {},
): Changed => {
  const item = itemOf(id);
  if (item.kind === "gallery")
    throw new InputError("a client gallery keeps its name: make a new one to change it");
  const changed = setItem(
    item.path,
    {
      ...(asked.title?.trim() ? { title: asked.title.trim() } : {}),
      ...(asked.name?.trim() && asked.name.trim() !== item.slug ? { name: asked.name.trim() } : {}),
    },
    job,
  );
  if (job.dryRun !== true && changed.path !== item.path)
    writeLocal(renamedIn(readLocal(localFile), item.path, changed.path), undefined, localFile);
  return changed;
};

/** Puts an album live, or makes it a draft. */
export const switchAlbum = (id: AlbumId, draft: boolean, job: Job = {}): Changed => {
  const item = itemOf(id);
  if (item.kind === "gallery")
    throw new InputError("a client gallery is never on the site: its links say who sees it");
  return switchItem(item.path, draft, [], job);
};

/** What deleting an album does: what goes from the site or bucket, and its folders let go. */
export interface Deleted {
  readonly path: AlbumId;
  /** The site's files deleted (a public item's), from the site's folder. */
  readonly files: readonly string[];
  /** How many of its files the host keeps until a clean-up (public), or deletes (a gallery). */
  readonly hosted: number;
  /** The client links revoked (a gallery's). */
  readonly links: readonly string[];
  /** Its folders, back to Local only unless another album has them. */
  readonly folders: readonly string[];
}

/**
 * Deletes an album: its record and own file, or a client gallery with its links and files; an
 * album that is only in the settings (not made yet), or a Local only folder, is only forgotten.
 * It runs only when `job.confirm` holds the album's address as typed, as its preview asked.
 *
 * @param hasCloud Whether the album is on the site or in the bucket, so there is more to delete.
 */
export const deleteAlbum = async (
  id: AlbumId,
  hasCloud: boolean,
  localFile: string,
  job: Job = {},
): Promise<Deleted> => {
  const local = readLocal(localFile);
  const folders = id.startsWith("/") ? [id] : (local.albums[id]?.map((f) => f.path) ?? []);
  const gone = hasCloud ? await removeItem(id, job) : undefined;
  if (job.dryRun !== true) {
    if (!gone && job.confirm?.[0] !== id) throw new InputError(`type ${id} to delete it`);
    writeLocal(forgotten(readLocal(localFile), id), undefined, localFile);
  }
  return {
    path: id,
    files: gone?.files ?? [],
    hosted: gone?.hosted ?? 0,
    links: gone?.links ?? [],
    folders,
  };
};

/** An album's details as the page may change them: blank fields stay as they are. */
export interface Details {
  readonly title?: string | undefined;
  readonly summary?: string | undefined;
  readonly cover?: number | undefined;
  readonly order?: string | undefined;
  readonly select?: string | undefined;
}

/** Changes an album's details: its title, one line, cover, order and rule. */
export const setDetails = (id: AlbumId, set: Details, job: Job = {}): Changed => {
  const item = itemOf(id);
  if (item.kind === "gallery")
    throw new InputError("a client gallery's details live in its folder's gallery.yaml");
  const input = Object.fromEntries(
    Object.entries(set).filter(([, v]) => v !== undefined && v !== ""),
  );
  return setItem(item.path, input, job);
};
