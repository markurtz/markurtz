// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's data as every part of the window reads it: the albums, the open album, its media,
 * and from those the pictures the filter and sort leave and the pictures picked. One query each,
 * shared through the query cache, so the views and both side columns read the same answer.
 *
 * @module
 */

import { type UseQueryResult, useQueries, useQuery } from "@tanstack/react-query";
import { createContext, useContext, useMemo } from "react";
import { type AlbumId, answer, api, type Picture, type PictureRef, type Stack } from "../api.ts";
import { duplicatesOf, type FilterContext, touchedOf } from "../filters/attention.ts";
import { passes } from "../filters/facets.ts";
import { type Filter, type Sort, useStore } from "./store.ts";

/** Every album, for the drop-down. */
export const useAlbums = () =>
  useQuery({ queryKey: ["albums"], queryFn: () => answer(api.albums.$get()) });

/** The album open, with its folders. */
export const useAlbum = () => {
  const [album] = useStore((s) => s.album);
  return useQuery({
    queryKey: ["album", album],
    queryFn: () => answer(api.albums.one.$get({ query: { id: album as string } })),
    enabled: album !== undefined,
  });
};

/** How an album's media is read: one query per album, which every reader shares. */
const mediaQuery = (album: AlbumId | undefined) => ({
  queryKey: ["album-media", album],
  queryFn: ({ signal }: { readonly signal: AbortSignal }) =>
    answer(api.albums.media.$get({ query: { id: album as string } }, { init: { signal } })),
  enabled: album !== undefined,
});

/** The open album's media: its pictures, merged from the cloud and its folders. */
export const useMedia = () => {
  const [album] = useStore((s) => s.album);
  return useQuery(mediaQuery(album));
};

/** The pictures of several albums read: each once, and whether every album is read. */
const joined = (
  results: readonly UseQueryResult<{ readonly pictures: readonly Picture[] }>[],
): { readonly pictures: readonly Picture[]; readonly read: boolean } => {
  const seen = new Set<string>();
  const pictures = results.flatMap((r) =>
    (r.data?.pictures ?? []).filter((p) => !seen.has(p.id) && seen.add(p.id)),
  );
  return { pictures, read: results.every((r) => r.data !== undefined) };
};

/**
 * The pictures the changes are about: the open album's and every album a change was collected in,
 * so the one list of changes, its review and its tidying reach every album, not only the open one.
 */
export const useChangedMedia = () => {
  const [album] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  const albums = [
    ...new Set([album, ...changes.map((c) => c.album)].filter((a) => a !== undefined)),
  ];
  return useQueries({ queries: albums.map(mediaQuery), combine: joined });
};

export { statusOf } from "../filters/states.ts";

/** The words a picture is found by. */
export const wordsOf = (p: Picture): string =>
  [
    ...(p.stack?.files.map((f) => f.name) ?? []),
    p.cloud?.name,
    p.facts.title,
    p.facts.headline,
    p.facts.caption,
    p.facts.alt,
    p.facts.town,
    p.facts.state,
    p.facts.country,
    ...p.facts.who,
    ...p.facts.what,
    ...p.facts.scene,
    ...p.facts.keywords,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();

/** Whether a picture has a tag, by its full path (`who|Family|Ana`). */
export const hasTag = (p: Picture, tag: string): boolean => {
  const at = tag.indexOf("|");
  const group = tag.slice(0, at) as "who" | "what" | "scene";
  const path = tag.slice(at + 1);
  return (p.facts[group] ?? []).includes(path);
};

/** The local stacks of some pictures: those with files here. */
export const stacksOf = (pictures: readonly Picture[]): Stack[] =>
  pictures.flatMap((p) => (p.stack ? [p.stack] : []));

/**
 * The files a write to a picture's facts goes to: its stack's, but not a camera's own file it was
 * exported from (a 360 film), which only its maker's app reads.
 */
export const writableFiles = (p: Picture): string[] =>
  p.stack?.files.flatMap((f) => (f.kind === "source" ? [] : [f.file])) ?? [];

/** A picture by what outlasts a reread: its files, its cloud copy, its fingerprint. */
export const refOf = (p: Picture): PictureRef => {
  const fingerprint = p.stack?.fingerprint ?? p.cloud?.fingerprint;
  return {
    files: p.stack?.files.map((f) => f.file) ?? [],
    ...(p.cloud ? { cloud: p.cloud.ref } : {}),
    ...(fingerprint === undefined ? {} : { fingerprint }),
  };
};

/** Whether a reference names this picture: a file, the cloud copy or the fingerprint in common. */
export const refersTo = (ref: PictureRef, p: Picture): boolean => {
  const own = refOf(p);
  return (
    ref.files.some((f) => own.files.includes(f)) ||
    (ref.cloud !== undefined &&
      own.cloud?.album === ref.cloud.album &&
      own.cloud.entry === ref.cloud.entry) ||
    (ref.fingerprint !== undefined && own.fingerprint === ref.fingerprint)
  );
};

/** A picture's name: its leading file's, else the cloud's. */
export const nameOf = (p: Picture): string => p.stack?.files[0]?.name ?? p.cloud?.name ?? p.id;

/** Whether the open album's files were checked against it: not when its check failed. */
export const useChecked = (): boolean => useMedia().data?.unchecked === undefined;

/** The pictures a filter leaves, in the order a sort puts them. */
export const shownOf = (
  pictures: readonly Picture[],
  context: FilterContext,
  filter: Filter,
  sort: Sort,
): Picture[] => {
  const out = pictures.filter((p) => passes(p, filter, context));
  // Pictures come in time order; only a name sort or a reversal needs work.
  const sorted =
    sort.by === "name" ? out.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b))) : out;
  return sort.desc ? sorted.toReversed() : sorted;
};

/**
 * What the filter and the marks know of the open album's pictures besides their facts: the
 * album, what the collected changes say of each picture, and which share their pixels.
 */
export const useFilterContext = (): FilterContext => {
  const media = useMedia();
  const [album] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  return useMemo(
    () => ({
      album,
      touched: touchedOf(changes, media.data?.pictures ?? []),
      duplicates: duplicatesOf(media.data),
      checked: media.data?.unchecked === undefined,
    }),
    [album, changes, media.data],
  );
};

/**
 * The pictures a view inside it shows, in place of the filter's: the Page view's map shows what
 * the page's own filters leave.
 */
export const ShownContext = createContext<readonly Picture[] | undefined>(undefined);

/** The open album's pictures as the filter and sort leave them, or as a {@link ShownContext} says. */
export const useShown = (): readonly Picture[] => {
  const media = useMedia();
  const context = useFilterContext();
  const [filter] = useStore((s) => s.filter);
  const [sort] = useStore((s) => s.sort);
  const given = useContext(ShownContext);
  const own = useMemo(
    () => shownOf(media.data?.pictures ?? [], context, filter, sort),
    [media.data, context, filter, sort],
  );
  return given ?? own;
};

/** The pictures picked, in the album's order, whether or not the filter shows them now. */
export const usePicked = (): readonly Picture[] => {
  const media = useMedia();
  const [selected] = useStore((s) => s.selected);
  return useMemo(
    () => (media.data?.pictures ?? []).filter((p) => selected.has(p.id)),
    [media.data, selected],
  );
};
