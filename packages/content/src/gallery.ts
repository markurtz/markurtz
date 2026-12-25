// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery and its page document: its photos as compose() reads them, and the page as a
 * share link sees it, with nothing left in it about photos the share leaves out. No schema is read
 * here, so the client portal can use it without zod.
 *
 * @module
 */

import type { Photo } from "@markurtz/media-contract/gallery";
import { anchorOf, byTime, sectionOf, wallTime, type ComposeItem } from "./compose.ts";
import type { GalleryBlock, GalleryPage } from "./schema.ts";

/** A gallery photo as compose() reads it: its part of the day, tags, town and file name. */
export const galleryItem = (photo: Photo): ComposeItem => ({
  id: photo.id,
  kind: photo.film ? "film" : "photo",
  taken: photo.taken,
  name: photo.file,
  part: photo.part,
  portrait: photo.h > photo.w,
  ...(photo.where !== undefined && { place: { town: photo.where } }),
  ...(photo.who && { who: photo.who }),
  ...(photo.what && { what: photo.what }),
  ...(photo.scene && { scene: photo.scene }),
});

/**
 * A gallery's page as a link to some of its photos sees it: covers, sections and blocks tied to
 * a photo it leaves out are gone, so a share never carries words about photos it doesn't show.
 * A section that takes none of the photos left goes too, with the blocks at its start or end.
 * The welcome note is for the whole gallery, so a link to some of it has none. A block at a time
 * sits by a photo of the whole gallery, as the page lays it out: where that photo is in a section,
 * the block stays only while the section does, and otherwise only when one of the share's photos
 * is in the same part of that day.
 * A written page's words before its first section are for the whole gallery too, and its section
 * stays only while a run of media in it, or its own picks, keeps a photo, so its title and words go
 * with its photos.
 *
 * @param page The gallery's page document.
 * @param photos The photos the link sees.
 * @param all The gallery's photos: always given, as the link's photos alone can't tell a share
 *   of some photos from the whole gallery.
 */
export const pageForPhotos = (
  page: GalleryPage,
  photos: readonly Photo[],
  all: readonly Photo[],
): GalleryPage => {
  const ids = new Set<string | number>(photos.map((p) => p.id));
  const whole = all.every((p) => ids.has(p.id));
  const timeline = all.toSorted(byTime);
  // Which section each photo of the whole gallery is in, as the page lays it out.
  const home = sectionOf(page.sections, all.map(galleryItem));
  const shownParts = new Set(photos.map((p) => `${wallTime(p.taken).slice(0, 10)} ${p.part}`));
  const has = (ref: string | number): boolean => ids.has(ref);
  const covers = page.top?.covers?.filter(has) ?? [];
  // A section's hand picks narrow to the photos left; one of picks alone that keeps none goes.
  const narrowed = page.sections.flatMap((s) => {
    const items = s.rule?.items?.filter(has);
    if (!s.rule || items === undefined) return [s];
    const { items: _, ...parts } = s.rule;
    if (items.length > 0) return [{ ...s, rule: { ...parts, items } }];
    return Object.keys(parts).length > 0 ? [{ ...s, rule: parts }] : [];
  });
  // A section that owns no photo left shows nothing; dropping it changes no other section's photos.
  const owned = new Set(sectionOf(narrowed, photos.map(galleryItem)).values());
  // A written section owns the photos it picks and those of the runs of media at its start or end.
  const runIn = new Set([
    ...page.blocks.flatMap((b) => {
      const at = b.at;
      const section = at && ("start" in at ? at.start : "end" in at ? at.end : undefined);
      return b.type === "media" && section !== undefined && b.items.some(has) ? [section] : [];
    }),
    ...narrowed.filter((s) => s.rule?.items?.length).map((s) => s.id),
  ]);
  const sections =
    page.flow === "written"
      ? narrowed.filter((s) => whole || runIn.has(s.id))
      : narrowed.filter((s) => owned.has(s.id));
  const kept = new Set(sections.map((s) => s.id));
  const blocks = page.blocks.flatMap((b): GalleryBlock[] => {
    const at = b.at;
    if (at && "before" in at && !has(at.before)) return [];
    if (at && "after" in at && !has(at.after)) return [];
    if (at && "start" in at && !kept.has(at.start)) return [];
    if (at && "end" in at && !kept.has(at.end)) return [];
    if (at && "time" in at && !whole) {
      const by = anchorOf(timeline, wallTime(at.time));
      const section = by && home.get(by.id);
      const shown =
        section === undefined
          ? by !== undefined && shownParts.has(`${wallTime(by.taken).slice(0, 10)} ${by.part}`)
          : kept.has(section);
      if (!shown) return [];
    }
    if (!at && !whole && b.type !== "media") return [];
    if (b.type === "place" && typeof b.places === "object" && "section" in b.places)
      return kept.has(b.places.section) ? [b] : [];
    if (b.type === "media") {
      const items = b.items.filter(has);
      return items.length > 0 ? [{ ...b, items }] : [];
    }
    return [b];
  });
  const { covers: _, ...top } = page.top ?? {};
  const { intro: __, ...rest } = page;
  return {
    ...(whole ? page : rest),
    ...(page.top && { top: covers.length > 0 ? { ...top, covers } : top }),
    sections,
    blocks,
  };
};
