// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Making, switching and deleting albums, and what each does to the local settings: a new album
 * takes its folders, a page renamed on the site keeps them under its new address, and a deleted
 * one lets them go.
 *
 * @module
 */

import { existsSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Document, isMap, type YAMLMap } from "yaml";
import { openFacts, saveFacts } from "../../catalog/items.ts";
import { GALLERY_YAML } from "../../sync/gallery.ts";
import { itemOf } from "../../catalog/records.ts";
import { dropTicked } from "../../sync/ticked.ts";
import { type Made, newItem, slugOf } from "../../catalog/new.ts";
import { removeItem } from "../../catalog/remove.ts";
import { type Changed, setItem } from "../../catalog/set.ts";
import { InputError, type Job } from "../../shared/job.ts";
import { gather, type Kind, kindOf } from "../../meta/files.ts";
import { dropHeld } from "../albums/held.ts";
import { type Attached, checkLocal, type Local, readLocal, writeLocal } from "../albums/local.ts";
import { waitingFile } from "../cloud-edit/waiting.ts";
import { historyFile } from "../history/log.ts";
import type { AlbumId } from "../albums/types.ts";

/** A folder as a new album or Add folder gives it. */
export interface FolderAsked {
  readonly path: string;
}

/** Settings with folders attached to an album. */
export const attachTo = (local: Local, album: AlbumId, folders: readonly FolderAsked[]): Local => {
  const own: Attached[] = [...(local.albums[album] ?? [])];
  for (const f of folders) if (!own.some((o) => o.path === f.path)) own.push({ path: f.path });
  return { ...local, albums: { ...local.albums, [album]: own } };
};

/** Settings with an album's folders kept under its new address. */
export const renamedIn = (local: Local, from: AlbumId, to: AlbumId): Local => {
  const { [from]: own, ...rest } = local.albums;
  return own ? { ...local, albums: { ...rest, [to]: own } } : local;
};

/**
 * What this machine keeps for an album under its address, besides its ticked list and held
 * edits: the edits waiting for its folders, and its history.
 */
const keptFor = (localFile: string, album: AlbumId): string[] => [
  waitingFile(localFile, album),
  historyFile(localFile, album),
];

/**
 * A page renamed on the site keeps what this machine has for it: its folders stay attached under
 * its new address, and its waiting edits and history go with it.
 *
 * @returns The settings as written, or nothing when the page had no folders attached.
 */
export const albumMoved = (localFile: string, from: AlbumId, to: AlbumId): Local | undefined => {
  const was = keptFor(localFile, from);
  keptFor(localFile, to).forEach((file, i) => {
    if (existsSync(was[i] as string)) renameSync(was[i] as string, file);
  });
  const local = readLocal(localFile);
  if (!local.albums[from]) return undefined;
  return writeLocal(renamedIn(local, from, to), undefined, localFile);
};

/**
 * A page deleted on the site leaves nothing of it on this machine: its folders are no longer
 * attached, and its held and waiting edits go. Its history stays, as the trash keeps the page.
 *
 * @returns The settings as written, or nothing when the page had no folders attached.
 */
export const albumGone = (localFile: string, album: AlbumId): Local | undefined => {
  dropHeld(localFile, album);
  rmSync(waitingFile(localFile, album), { force: true });
  const local = readLocal(localFile);
  if (!local.albums[album]) return undefined;
  return writeLocal(forgotten(local, album), undefined, localFile);
};

/** Settings without an album: its folders are no longer attached to it (nothing on disk changes). */
export const forgotten = (local: Local, album: AlbumId): Local => {
  const { [album]: _own, ...rest } = local.albums;
  return { ...local, albums: rest };
};

/**
 * The settings with folders attached to a new album, checked as a write would check them, but
 * nothing written.
 *
 * @throws InputError for a folder that isn't there.
 */
const attachable = (local: Local, album: AlbumId, folders: readonly FolderAsked[]): Local => {
  const next = checkLocal(attachTo(local, album, folders));
  for (const f of folders)
    if (!statSync(f.path, { throwIfNoEntry: false })?.isDirectory())
      throw new InputError(`${f.path}: no such folder`);
  return next;
};

/** The kinds of file a client gallery sends. */
const SENDABLE: ReadonlySet<Kind> = new Set(["image", "video"]);

/** A new album as the page asks for it. */
export interface NewAlbum {
  /** An item kind, or `gallery` for a client gallery. */
  readonly kind: string;
  readonly title: string;
  /** Its short name; from the title otherwise. */
  readonly name?: string | undefined;
  /** Start off the site; every new album does unless told. */
  readonly draft?: boolean | undefined;
  /** A new project's kind of making. */
  readonly type?: string | undefined;
  /** A new album's region, when its pictures' country tells none. */
  readonly region?: string | undefined;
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
  /** A client gallery's gallery.yaml its title is written into, when it has no title yet. */
  readonly titled?: string;
  /** For a client gallery: how many photos and films its folders hold, to tick for it. */
  readonly found?: number;
}

/**
 * Where a new client gallery's title goes: its first folder's gallery.yaml, unless that already
 * names one (Mark's own word stays).
 */
const titleFile = (folder: string): string | undefined => {
  const file = join(folder, GALLERY_YAML);
  if (!existsSync(file)) return file;
  const value: unknown = openFacts(file).toJS();
  const named = typeof value === "object" && value !== null && "title" in value;
  return named ? undefined : file;
};

/** Writes a title into a gallery.yaml, making the file when it has none. */
const writeTitle = (file: string, title: string): void => {
  const was = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const doc = was === undefined ? new Document({}) : openFacts(file);
  if (!isMap(doc.contents)) doc.contents = doc.createNode({});
  (doc.contents as YAMLMap).items.unshift(doc.createPair("title", title));
  saveFacts(file, doc, was);
};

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
  let titled: string | undefined;
  let found: number | undefined;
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
    // A client gallery has a folder, checked above.
    titled = titleFile((folders[0] as { path: string }).path);
    // Photos and films a client can be sent: a RAW goes only by its export.
    found = gather(folders.map((f) => f.path)).filter((f) => SENDABLE.has(kindOf(f))).length;
  } else {
    const item = {
      kind: asked.kind,
      title,
      draft: asked.draft !== false,
      ...(asked.name?.trim() ? { name: asked.name.trim() } : {}),
      ...(asked.type ? { type: asked.type } : {}),
      ...(asked.region ? { region: asked.region } : {}),
      ...(folders[0] ? { from: folders[0].path } : {}),
    };
    made = await newItem(item, { ...job, dryRun: true });
    path = made.path;
    next = attachable(local, path, folders);
    if (job.dryRun !== true) made = await newItem(item, job);
  }
  if (job.dryRun !== true && folders.length) writeLocal(next, undefined, localFile);
  if (job.dryRun !== true && titled !== undefined) writeTitle(titled, title);
  return {
    path,
    kind: asked.kind,
    draft: asked.kind !== "gallery" && asked.draft !== false,
    folders: folders.map((f) => f.path),
    ...(made ? { made } : {}),
    ...(titled === undefined ? {} : { titled }),
    ...(found === undefined ? {} : { found }),
  };
};

/** What deleting an album does: what goes from the site or bucket, and its folders let go. */
export interface Deleted {
  readonly path: AlbumId;
  /** The site's files deleted (a public item's), from the site's folder. */
  readonly files: readonly string[];
  /** The files written by hand in its page folder, which go with it, by their names in it. */
  readonly own: readonly string[];
  /** How many of its files the host keeps until a clean-up (public), or deletes (a gallery). */
  readonly hosted: number;
  /** The client links revoked (a gallery's). */
  readonly links: readonly string[];
  /** Its folders, no longer attached to it. */
  readonly folders: readonly string[];
}

/**
 * Deletes an album: its record and own file, or a client gallery with its links and files; an
 * album that is only in the settings (not made yet) is only forgotten.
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
  const folders = local.albums[id]?.map((f) => f.path) ?? [];
  const gone = hasCloud ? await removeItem(id, job) : undefined;
  if (job.dryRun !== true) {
    if (!gone && job.confirm?.[0] !== id) throw new InputError(`type ${id} to delete it`);
    // Nothing kept for it on this machine outlives it: its folders, ticks, held and waiting edits.
    albumGone(localFile, id);
    dropTicked(id);
  }
  return {
    path: id,
    files: gone?.files ?? [],
    own: gone?.own ?? [],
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
}

/** Changes an album's details: its title, one line, cover and order. */
export const setDetails = (id: AlbumId, set: Details, job: Job = {}): Changed => {
  const item = itemOf(id);
  if (item.kind === "gallery")
    throw new InputError("a client gallery's details live in its folder's gallery.yaml");
  const input = Object.fromEntries(
    Object.entries(set).filter(([, v]) => v !== undefined && v !== ""),
  );
  return setItem(item.path, input, job);
};
