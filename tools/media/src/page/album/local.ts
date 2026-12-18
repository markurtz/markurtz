// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The local settings as the album column changes them: which folders feed which album, each with
 * its rule and skip list, and the Local only folders. Each change is written against the stamp it
 * was read with, so a change made elsewhere since is refused, not overwritten.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type AlbumId, answer, api, type Local } from "../api.ts";

/** An attached folder as the settings keep it. */
type Attached = Local["albums"][string][number];

/** Settings with a folder's place in an album changed (or added, when it isn't there yet). */
export const withFolder = (local: Local, album: AlbumId, folder: Attached): Local => {
  const own = local.albums[album] ?? [];
  const at = own.findIndex((f) => f.path === folder.path);
  const next = at === -1 ? [...own, folder] : own.map((f, i) => (i === at ? folder : f));
  return {
    ...local,
    albums: { ...local.albums, [album]: next },
    loose: local.loose.filter((l) => l !== folder.path),
  };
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

/**
 * Settings without a folder in an album. A folder no other album has stays in the app as Local
 * only, so its pictures aren't lost from sight.
 */
export const withoutFolder = (local: Local, album: AlbumId, path: string): Local => {
  const { [album]: own = [], ...rest } = local.albums;
  const left = own.filter((f) => f.path !== path);
  const elsewhere = Object.values(rest).some((fs) => fs.some((f) => f.path === path));
  return {
    ...local,
    albums: left.length ? { ...rest, [album]: left } : rest,
    loose: elsewhere || local.loose.includes(path) ? local.loose : [...local.loose, path],
  };
};

/** Settings with Local only folders added. */
export const withLoose = (local: Local, paths: readonly string[]): Local => ({
  ...local,
  loose: [...new Set([...local.loose, ...paths])],
});

/** The local settings, and a way to change them. */
export const useLocal = () => {
  const queries = useQueryClient();
  const read = useQuery({ queryKey: ["local"], queryFn: () => answer(api.local.$get()) });
  const save = useMutation({
    mutationFn: (change: (local: Local) => Local) => {
      const now = read.data;
      if (!now) throw new Error("the local settings aren't read yet");
      return answer(api.local.$put({ json: { local: change(now.local), stamp: now.stamp } }));
    },
    onSuccess: (saved) => {
      queries.setQueryData(["local"], saved);
      void queries.invalidateQueries({
        predicate: (q) => ["albums", "album", "album-media"].includes(String(q.queryKey[0])),
      });
    },
  });
  return { read, save };
};

/** Asks for folders with the Mac's own picker; none when it was cancelled. */
export const pickFolders = async (): Promise<string[]> =>
  (await answer(api["pick-folders"].$post())).paths;
