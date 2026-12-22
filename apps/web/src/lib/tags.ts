// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Photo tags as Studio shows them: a tag joins the filter once enough photos carry it, so the
 * filter fills in on its own as photos are uploaded. Below that, a photo shows the tag as plain
 * text. A tag is its Lightroom path under Who, What or Scene (`Animals|Birds|Penguin`), and every
 * level of it is a tag too, so Birds holds every bird and a family every one of its people.
 *
 * @module
 */

import { content, labels, type Work } from "./content";
import { slug } from "./html";
import { levelsOf } from "@markurtz/media-contract/tags";
import { TAG_GROUPS, tagLeaf, type Media, type TagGroup } from "./content/schema";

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
  /** Its last level, as pages show it. */
  readonly name: string;
  /** Its full path under its group. */
  readonly path: string;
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
 * @returns The tags in label order within each group (a level just before what it holds), Who first.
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
        for (const path of (tags?.[group] ?? []).flatMap(levelsOf)) {
          // A path in two groups is one tag in the address, so it is one tag here, under its first.
          const value = tagValue(path);
          const tag = found.get(value) ?? { name: tagLeaf(path), path, group, value, photos: [] };
          if (!tag.photos.some((p) => p.key === key)) tag.photos.push({ album, n: i + 1, key });
          found.set(value, tag);
        }
    });
  // A level that has no label of its own sorts by the first label under it.
  const order = (t: PhotoTag): number =>
    TAG_GROUPS.indexOf(t.group) * 1000 +
    labels.media[t.group].findIndex((l) => l === t.path || l.startsWith(`${t.path}|`));
  return [...found.values()].toSorted((a, b) => order(a) - order(b));
};

/** The tags the filter offers: those on at least {@link TAG_MIN} photos. */
export const filterTags = (tags: readonly PhotoTag[] = photoTags()): PhotoTag[] =>
  tags.filter((t) => t.photos.length >= TAG_MIN);

/**
 * One photo's own tags (not the levels above them), for the photo's own page, each with the tag
 * its chip opens in Studio's filter: itself when the filter offers it, else the nearest level above
 * it that the filter offers (Penguin on two photos opens Birds), else none.
 *
 * @param key The photo's key.
 * @param tags Every tag, from {@link photoTags}.
 */
export const tagsOfPhoto = (
  key: string,
  tags: readonly PhotoTag[] = photoTags(),
): { tag: PhotoTag; to: PhotoTag | undefined }[] => {
  const its = tags.filter((t) => t.photos.some((p) => p.key === key));
  const offered = (t: PhotoTag): boolean => t.photos.length >= TAG_MIN;
  return its
    .filter((t) => !its.some((o) => o.group === t.group && o.path.startsWith(`${t.path}|`)))
    .map((tag) => ({
      tag,
      to: offered(tag)
        ? tag
        : its
            .filter((o) => o.group === tag.group && tag.path.startsWith(`${o.path}|`) && offered(o))
            .toSorted((a, b) => b.path.length - a.path.length)[0],
    }));
};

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
