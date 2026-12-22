// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The local settings as the album column changes them: which folders feed which album, each with
 * its rule, the files it excludes, and which of its subfolders go with it. Each change is written
 * against the stamp it was read with, so a change made elsewhere since is refused, not overwritten.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type AlbumId, answer, api, type Local, useReread } from "../api.ts";

/** An attached folder as the settings keep it. */
type Attached = Local["albums"][string][number];

/** Settings with a folder's place in an album changed (or added, when it isn't there yet). */
export const withFolder = (local: Local, album: AlbumId, folder: Attached): Local => {
  const own = local.albums[album] ?? [];
  const at = own.findIndex((f) => f.path === folder.path);
  const next = at === -1 ? [...own, folder] : own.map((f, i) => (i === at ? folder : f));
  return { ...local, albums: { ...local.albums, [album]: next } };
};

/** Settings with folders added to an album (each a folder of its own rule, none skipped). */
export const withFolders = (local: Local, album: AlbumId, paths: readonly string[]): Local =>
  paths.reduce(
    (l, path) =>
      (l.albums[album] ?? []).some((f) => f.path === path)
        ? l
        : withFolder(l, album, { path, skip: [] }),
    local,
  );

/** Settings with some of an attached folder's settings changed, the rest as they were. */
export const withFolderSet = (
  local: Local,
  album: AlbumId,
  path: string,
  patch: Partial<Omit<Attached, "path">>,
): Local => {
  const was = (local.albums[album] ?? []).find((f) => f.path === path);
  if (!was) return local;
  const next: Record<string, unknown> = { ...was, ...patch };
  // A setting set back to its default leaves the file.
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k];
  return withFolder(local, album, next as Attached);
};

/** Whether a path is a folder or inside it. */
const isIn = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

/** The folder of an album a file comes in by: the nearest attached folder that holds it. */
export const folderFor = (local: Local, album: AlbumId, file: string): string | undefined =>
  (local.albums[album] ?? [])
    .map((f) => f.path)
    .filter((f) => isIn(file, f))
    .reduce<string | undefined>(
      (a, f) => (a === undefined || f.length > a.length ? f : a),
      undefined,
    );

/** A file's name, its folders aside. */
const nameOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1);

/**
 * Settings with files excluded from an album by hand, or included again: each file's name goes on,
 * or off, the exclude list of the album's folder it comes in by. A file in no folder of the album
 * is passed over.
 */
export const withExcluded = (
  local: Local,
  album: AlbumId,
  files: readonly string[],
  excluded = true,
): Local =>
  files.reduce((l, file) => {
    const path = folderFor(l, album, file);
    const folder = (l.albums[album] ?? []).find((f) => f.path === path);
    if (!folder) return l;
    const name = nameOf(file).toLowerCase();
    const rest = folder.skip.filter((s) => s.toLowerCase() !== name);
    return withFolder(l, album, { ...folder, skip: excluded ? [...rest, nameOf(file)] : rest });
  }, local);

/** Settings without a folder in an album (nothing on disk changes). */
export const withoutFolder = (local: Local, album: AlbumId, path: string): Local => {
  const { [album]: own = [], ...rest } = local.albums;
  const left = own.filter((f) => f.path !== path);
  return { ...local, albums: left.length ? { ...rest, [album]: left } : rest };
};

/** The local settings, and a way to change them. */
export const useLocal = () => {
  const queries = useQueryClient();
  const reread = useReread("local");
  const read = useQuery({ queryKey: ["local"], queryFn: () => answer(api.local.$get()) });
  const save = useMutation({
    mutationFn: (change: (local: Local) => Local) => {
      const now = read.data;
      if (!now) throw new Error("the local settings aren't read yet");
      return answer(api.local.$put({ json: { local: change(now.local), stamp: now.stamp } }));
    },
    onSuccess: (saved) => {
      queries.setQueryData(["local"], saved);
      reread();
    },
  });
  return { read, save };
};

/** The folders beneath an attached folder, with their counts; read again as the settings change. */
export const useTree = (path: string, enabled = true) =>
  useQuery({
    queryKey: ["tree", path],
    queryFn: () => answer(api.albums.tree.$get({ query: { path } })),
    enabled,
  });

/** Asks for folders with the Mac's own picker; none when it was cancelled. */
export const pickFolders = async (): Promise<string[]> =>
  (await answer(api["pick-folders"].$post())).paths;
