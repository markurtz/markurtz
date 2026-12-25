// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's pictures and films as compose() lays them out, from its media record: each with its
 * number, kind, time, place and tags, and what the page needs to draw it (its key and size). The
 * same items go into the page as data, so the toolbar can lay the page out again in the browser.
 *
 * @module
 */

import { fileKey, shownFiles, type MediaRecord } from "@markurtz/media-contract/records";
import { allLevels, publicPaths, tagLeaf, TAG_GROUPS } from "@markurtz/media-contract/tags";
import type { ComposeItem } from "@markurtz/content/compose";

/** One picture or film of a page, laid out by compose() and drawn by the page. */
export interface PageItem extends ComposeItem {
  readonly id: number;
  /** Its media key, `<page path>/<nn>`. */
  readonly key: string;
  /** Its size in pixels, for its shape in the grid. */
  readonly w: number;
  readonly h: number;
  /** Its town's pin, as latitude and longitude, for maps. */
  readonly pin?: readonly [number, number] | undefined;
}

/**
 * One shown picture or film as a page item.
 *
 * @param path Its page path, which its media key starts with.
 * @param f Its file in the media record.
 */
const itemOf = (path: string, f: ReturnType<typeof shownFiles>[number]): PageItem => {
  // Levels that only organize Lightroom's tree never reach a page.
  const tags = Object.fromEntries(
    TAG_GROUPS.map((g) => [g, publicPaths(f.tags?.[g])] as const).filter(([, v]) => v.length),
  ) as Partial<Record<(typeof TAG_GROUPS)[number], string[]>>;
  const w = f.width ?? 16;
  const h = f.height ?? 9;
  const words = [
    f.title,
    f.headline,
    f.caption,
    f.alt,
    f.place?.name,
    f.place?.town,
    f.place?.state,
    f.place?.country,
    ...TAG_GROUPS.flatMap((g) => allLevels(tags[g]).map(tagLeaf)),
  ];
  return {
    id: f.n,
    kind: f.kind === "video" ? "film" : "photo",
    key: fileKey(path, f.n),
    w,
    h,
    ...(f.taken && { taken: f.taken }),
    name: f.title ?? f.headline ?? f.name,
    ...(f.place && {
      place: {
        name: f.place.name,
        town: f.place.town,
        state: f.place.state,
        country: f.place.country,
      },
    }),
    ...tags,
    ...(f.place?.pin && { pin: f.place.pin }),
    ...(f.camera && { camera: f.camera }),
    ...(f.priority && { priority: f.priority }),
    ...(h > w && { portrait: true }),
    text: words.filter(Boolean).join(" ").toLowerCase(),
  };
};

/**
 * A page's pictures and films, drafts left out, PDFs and downloads too.
 *
 * @param path Its page path, such as `studio/albums/antarctica`.
 * @param record Its media record; none gives none.
 * @param leave File numbers to leave out, such as a film the page's top plays.
 */
export const pageItems = (
  path: string,
  record: MediaRecord | undefined,
  leave: readonly number[] = [],
): PageItem[] =>
  (record ? shownFiles(record) : [])
    .filter((f) => (f.kind === "image" || f.kind === "video") && !leave.includes(f.n))
    .map((f) => itemOf(path, f));
