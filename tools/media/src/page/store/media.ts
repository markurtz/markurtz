// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album's data as every part of the window reads it: the albums, the open album, its media,
 * and from those the pictures the filter and sort leave and the pictures picked. One query each,
 * shared through the query cache, so the five views and both side columns read the same answer.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  type AlbumId,
  answer,
  api,
  type Picture,
  type PictureRef,
  type Stack,
  type Status,
} from "../api.ts";
import { groupOf } from "../model.ts";
import { type Filter, type Side, type Sort, useStore } from "./store.ts";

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

/** The open album's media: its pictures, merged from the cloud and its folders. */
export const useMedia = () => {
  const [album] = useStore((s) => s.album);
  return useQuery({
    queryKey: ["album-media", album],
    queryFn: ({ signal }) =>
      answer(api.albums.media.$get({ query: { id: album as string } }, { init: { signal } })),
    enabled: album !== undefined,
  });
};

/**
 * A picture's status with an album: its local files' standing there, else what the cloud has
 * (a draft, or on the site). A picture with neither has none.
 */
export const statusOf = (p: Picture, album: AlbumId | undefined): Status | undefined => {
  const own = p.stack?.standings.find((s) => s.to === album)?.status;
  if (own) return own;
  if (!p.cloud) return undefined;
  if (p.cloud.ref.album.startsWith("studio/clients/")) return "client";
  return p.cloud.draft ? "draft" : "public";
};

/** The words a picture is found by. */
const wordsOf = (p: Picture): string =>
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

/**
 * Whether a picture is on one side of the next Sync. After it: every picture that will be on the
 * site, those leaving included (they carry their mark), but not one with no cloud copy that won't
 * go (not selected, blocked, or with no status here). Now: only the pictures with a cloud copy. A
 * Local only folder has no site, so it shows everything on both sides.
 */
export const onSide = (p: Picture, album: AlbumId | undefined, side: Side): boolean => {
  if (album === undefined || album.startsWith("/") || p.cloud) return true;
  if (side === "now") return false;
  const status = statusOf(p, album);
  return status !== undefined && status !== "not selected" && status !== "blocked";
};

/**
 * The pictures a filter and sort leave, on one side of the next Sync (`onSide`). A status filter
 * or a pick of pictures reaches its pictures whichever side is shown, so a warning or a blocked
 * count never leads to nothing.
 */
export const shownOf = (
  pictures: readonly Picture[],
  album: AlbumId | undefined,
  filter: Filter,
  sort: Sort,
  side: Side,
): Picture[] => {
  const words = filter.words.toLowerCase().split(/\s+/).filter(Boolean);
  const only = new Set(filter.only);
  const out = pictures.filter((p) => {
    if (!filter.status && !only.size && !onSide(p, album, side)) return false;
    if (only.size && !only.has(p.id)) return false;
    if (filter.where && p.where !== filter.where) return false;
    if (filter.noAlt && p.facts.alt) return false;
    if (filter.status) {
      const status = statusOf(p, album);
      if (!status || (status !== filter.status && groupOf(status) !== filter.status)) return false;
    }
    if (!filter.tags.every((t) => hasTag(p, t))) return false;
    const text = wordsOf(p);
    return words.every((w) => text.includes(w));
  });
  // Pictures come in time order; only a name sort or a reversal needs work.
  const sorted =
    sort.by === "name" ? out.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b))) : out;
  return sort.desc ? sorted.toReversed() : sorted;
};

/** The open album's pictures as the filter, sort and side leave them. */
export const useShown = (): readonly Picture[] => {
  const media = useMedia();
  const [album] = useStore((s) => s.album);
  const [filter] = useStore((s) => s.filter);
  const [sort] = useStore((s) => s.sort);
  const [side] = useStore((s) => s.side);
  return useMemo(
    () => shownOf(media.data?.pictures ?? [], album, filter, sort, side),
    [media.data, album, filter, sort, side],
  );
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
