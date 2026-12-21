// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * How a page opens, from its page document's `top`: its layout (the cover behind the title, a
 * film, the cover beside it, or no cover) and its covers. One cover is the page's picture; more
 * cross-fade as a slideshow, the first also its card's picture and its link preview.
 *
 * @module
 */

import { fileKey, shownFiles } from "@markurtz/media-contract/records";
import type { ItemRef, Layout } from "@markurtz/page-format/schema";
import { content } from "./content";

/**
 * A page's covers that its media record shows as pictures, as media keys, in the order its top
 * names them.
 *
 * @param path Its page path, such as `studio/albums/antarctica`.
 * @param covers Its top's covers, by number.
 */
export const coverKeys = (path: string, covers: readonly ItemRef[] = []): string[] => {
  const record = content.records.get(path);
  const shown = record ? shownFiles(record).filter((f) => f.kind === "image") : [];
  return covers.flatMap((n) => (shown.some((f) => f.n === n) ? [fileKey(path, n as number)] : []));
};

/**
 * The covers a page's top cross-fades to after its first picture: its other covers, the first
 * picture left out.
 *
 * @param first The picture the top shows first.
 */
export const slidesOf = (
  path: string,
  covers: readonly ItemRef[] | undefined,
  first: string | undefined,
): string[] => (first ? coverKeys(path, covers).filter((k) => k !== first) : []);

/**
 * Whether a page's media record has photos or films beyond the pictures its top shows: a recipe
 * then gets its Photos tab.
 *
 * @param first The picture the top shows first.
 */
export const hasMore = (
  path: string,
  covers: readonly ItemRef[] | undefined,
  first: string | undefined,
): boolean => {
  const record = content.records.get(path);
  if (!record) return false;
  const top = new Set([...coverKeys(path, covers), ...(first ? [first] : [])]);
  return shownFiles(record).some(
    (f) => (f.kind === "image" || f.kind === "video") && !top.has(fileKey(path, f.n)),
  );
};

/** The layouts DetailTop draws: a film top is the page's own to draw. */
export type TopMode = Exclude<Layout, "film">;

/**
 * The layout a page's top takes: its document's, else the page type's own. A film top needs a
 * film: without one the page opens the type's way.
 *
 * @param layout The document's layout, if it gives one.
 * @param fallback The page type's own.
 */
export const topMode = (layout: Layout | undefined, fallback: TopMode): TopMode =>
  layout === undefined || layout === "film" ? fallback : layout;
