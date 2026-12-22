// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Exclude from album: the selected pictures' files go on their folder's Excluded list in the local
 * settings, so the album leaves them out from the next Sync on. Nothing on disk changes, and Undo
 * takes the same names off again.
 *
 * @module
 */

import type { AlbumId, Local, Picture } from "../api.ts";
import { lastName } from "../model.ts";

/** Whether a path is a folder or inside it. */
const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

/** The file names to exclude, by the attached folder each goes on. */
export type Exclusions = ReadonlyMap<string, readonly string[]>;

/**
 * Which names go on which of the album's folders: each picture's files, on the nearest attached
 * folder that holds its leading file. A picture with no file here, or in no attached folder, has
 * nothing to exclude.
 */
export const exclusionsOf = (
  local: Local,
  album: AlbumId,
  pictures: readonly Picture[],
): Exclusions => {
  const attached = local.albums[album] ?? [];
  // The nearest folder first: the longest path that holds a file.
  const folders = attached.map((f) => f.path).toSorted((x, y) => y.length - x.length);
  const out = new Map<string, string[]>();
  for (const p of pictures) {
    const lead = p.stack?.files[0]?.file;
    if (lead === undefined) continue;
    const folder = folders.find((f) => inside(lead, f));
    if (folder === undefined) continue;
    const names = out.get(folder) ?? [];
    // Names already on the list stay out, so Undo leaves them there.
    const had = attached.find((f) => f.path === folder)?.skip ?? [];
    for (const f of p.stack?.files ?? []) {
      const name = lastName(f.file);
      const same = (n: string): boolean => n.toLowerCase() === name.toLowerCase();
      if (!names.some(same) && !had.some(same)) names.push(name);
    }
    if (names.length) out.set(folder, names);
  }
  return out;
};

/**
 * How many pictures besides those picked the same names take out: a skip list goes by file name,
 * so another subfolder's IMG_0412.jpg leaves with the one picked.
 */
export const alsoExcluded = (
  exclusions: Exclusions,
  pictures: readonly Picture[],
  picked: ReadonlySet<string>,
): number =>
  pictures.filter(
    (p) =>
      !picked.has(p.id) &&
      (p.stack?.files ?? []).some((f) =>
        [...exclusions].some(
          ([folder, names]) =>
            inside(f.file, folder) &&
            names.some((n) => n.toLowerCase() === lastName(f.file).toLowerCase()),
        ),
      ),
  ).length;

/** How many of some pictures can be excluded: those in one of the album's folders. */
export const excludable = (
  local: Local | undefined,
  album: AlbumId,
  pictures: readonly Picture[],
): number => {
  if (!local) return 0;
  const folders = (local.albums[album] ?? []).map((f) => f.path);
  return pictures.filter((p) => {
    const lead = p.stack?.files[0]?.file;
    return lead !== undefined && folders.some((f) => inside(lead, f));
  }).length;
};

/** A folder with another Excluded list. */
const withSkip = <T extends { readonly skip: readonly string[] }>(
  folder: T,
  skip: readonly string[],
): T => ({ ...folder, skip });

/** Settings with the names added to (or, with `undo`, taken off) their folders' Excluded lists. */
export const withExclusions = (
  local: Local,
  album: AlbumId,
  exclusions: Exclusions,
  undo = false,
): Local => {
  const own = local.albums[album];
  if (!own) return local;
  const next = own.map((f) => {
    const names = exclusions.get(f.path);
    if (!names) return f;
    const lower = new Set(names.map((n) => n.toLowerCase()));
    const kept = f.skip.filter((s) => !lower.has(s.toLowerCase()));
    return withSkip(f, undo ? kept : [...kept, ...names]);
  });
  return { ...local, albums: { ...local.albums, [album]: next } };
};
