// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a photo's or film's About panel shows (AboutPanel.astro): its caption, its Who, What and
 * Scene tags, its place with a pin for a small map, how it was taken, and the section of its page
 * it falls in.
 *
 * @module
 */

import { shownFiles, tagLeaf, TAG_GROUPS, type TagGroup } from "@markurtz/media-contract/records";
import { sectionOf } from "@markurtz/content/compose";
import type { PageLayout } from "@markurtz/content/schema";
import { content } from "./content";
import { pageItems, type PageItem } from "./page-items";
import { photoDetails } from "./studio";

/** One file's About. */
export interface About {
  readonly caption?: string | undefined;
  /** Its tags by group, by their last level, in its record's order. */
  readonly tags: readonly { readonly group: TagGroup; readonly names: readonly string[] }[];
  readonly place?:
    | {
        readonly name: string;
        readonly country?: string | undefined;
        readonly pin?: readonly [number, number] | undefined;
      }
    | undefined;
  /** Its camera, lens and settings. */
  readonly taken: readonly string[];
  /** The title of the section of its page it falls in, when it has one. */
  readonly section?: string | undefined;
}

/**
 * A file's About, from its page's media record and page document.
 *
 * @param path Its page path, such as `studio/albums/antarctica`.
 * @param n Its file number.
 * @param layout Its page's layout, for its section.
 * @param items The page's items when the caller has them already (every file, none left out), so
 *   a page asking about each of its tiles reads its record once.
 * @returns Nothing for a file its record doesn't show, or one it says nothing about.
 */
export const aboutOf = (
  path: string,
  n: number,
  layout?: PageLayout,
  items?: readonly PageItem[],
): About | undefined => {
  const record = content.records.get(path);
  const file = record && shownFiles(record).find((f) => f.n === n);
  if (!record || !file) return undefined;
  const item = (items ?? pageItems(path, record)).find((i) => i.id === n);
  const tags = TAG_GROUPS.flatMap((group) => {
    const paths = item?.[group] ?? [];
    return paths.length ? [{ group, names: paths.map(tagLeaf) }] : [];
  });
  const sectionId = layout && item ? sectionOf(layout.sections, [item]).get(item.id) : undefined;
  const section = layout?.sections.find((s) => s.id === sectionId)?.title;
  const where = file.place?.name ?? file.place?.town ?? file.place?.state ?? file.place?.country;
  const about = {
    caption: file.caption ?? file.headline,
    tags,
    place: where
      ? {
          name: where,
          country: where === file.place?.country ? undefined : file.place?.country,
          pin: file.place?.pin,
        }
      : undefined,
    taken: photoDetails({ camera: file.camera, lens: file.lens, exposure: file.exposure }),
    section,
  };
  // Nothing to tell: no panel.
  return about.caption || tags.length || where || about.taken.length || section ? about : undefined;
};
