// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Photo tags as Studio shows them: a tag joins the filter once enough photos carry it, so the
 * filter fills in on its own as photos are uploaded. Below that, a photo shows the tag as plain
 * text.
 *
 * @module
 */

import { content, labels, type Work } from "./content";
import { slug } from "./html";
import { TAG_GROUPS, type Media, type TagGroup } from "./content/schema";

/** How many photos must carry a tag before the filter offers it. */
export const TAG_MIN = 3;

/** One photo that carries a tag: its album and its number there. */
export interface TaggedPhoto {
  readonly album: Work;
  readonly n: number;
  readonly key: string;
}

/** One tag with every public photo that carries it, in album order. */
export interface PhotoTag {
  readonly name: string;
  readonly group: TagGroup;
  /** The tag in an address, from {@link tagValue}. */
  readonly value: string;
  readonly photos: readonly TaggedPhoto[];
}

/**
 * A tag as it sits in an address and an element id: lower case, accents dropped, every run of
 * other characters a single hyphen, as the list's own filters write theirs.
 */
export const tagValue = (name: string): string =>
  slug(name.normalize("NFKD").replace(/\p{M}/gu, ""));

/**
 * Every tag on a public album photo, with its photos.
 *
 * @param albums The albums, in the order Studio lists them.
 * @param media The media list.
 * @returns The tags in label order within each group, subjects first.
 */
export const photoTags = (
  albums: readonly Work[] = content.studio,
  media: Media = content.media,
): PhotoTag[] => {
  const byKey = new Map(media.images.map((m) => [m.key, m]));
  const found = new Map<string, PhotoTag & { photos: TaggedPhoto[] }>();
  for (const album of albums)
    album.photos.forEach((key, i) => {
      const tags = byKey.get(key)?.tags;
      for (const group of TAG_GROUPS)
        for (const name of tags?.[group] ?? []) {
          // A name in two groups is one tag in the address, so it is one tag here, under its first.
          const value = tagValue(name);
          const tag = found.get(value) ?? { name, group, value, photos: [] };
          if (!tag.photos.some((p) => p.key === key)) tag.photos.push({ album, n: i + 1, key });
          found.set(value, tag);
        }
    });
  const order = (t: PhotoTag): number =>
    TAG_GROUPS.indexOf(t.group) * 1000 + labels.media[t.group].indexOf(t.name);
  return [...found.values()].toSorted((a, b) => order(a) - order(b));
};

/** The tags the filter offers: those on at least {@link TAG_MIN} photos. */
export const filterTags = (tags: readonly PhotoTag[] = photoTags()): PhotoTag[] =>
  tags.filter((t) => t.photos.length >= TAG_MIN);

/**
 * One photo's tags, each with whether the filter offers it, for the photo's own page.
 *
 * @param key The photo's key.
 * @param tags Every tag, from {@link photoTags}.
 */
export const tagsOfPhoto = (
  key: string,
  tags: readonly PhotoTag[] = photoTags(),
): { tag: PhotoTag; linked: boolean }[] =>
  tags
    .filter((t) => t.photos.some((p) => p.key === key))
    .map((tag) => ({ tag, linked: tag.photos.length >= TAG_MIN }));

/**
 * A tag's photos grouped by album, in album order.
 *
 * @param tag The tag.
 */
export const byAlbum = (tag: PhotoTag): { album: Work; photos: TaggedPhoto[] }[] => {
  const groups = new Map<string, { album: Work; photos: TaggedPhoto[] }>();
  for (const p of tag.photos) {
    const g = groups.get(p.album.slug) ?? { album: p.album, photos: [] };
    g.photos.push(p);
    groups.set(p.album.slug, g);
  }
  return [...groups.values()];
};
