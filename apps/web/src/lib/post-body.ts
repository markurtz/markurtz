// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The pictures a hosted post keeps beside its page.yaml (`./chart.png`) until the Site manager moves
 * them to the media host: a text row's words are split around a line that is only such a picture,
 * so the site's own picture pipeline draws it.
 *
 * @module
 */

import type { ImageMetadata } from "astro";
import { ContentError } from "./content";

/** A line that starts or ends a code block. */
const FENCE = /^\s*(?:```|~~~)/;

/** A picture kept beside its post: its file, and its words for screen readers. */
export interface LocalPicture {
  readonly src: string;
  readonly alt: string;
}

/** A line that is only a picture kept beside the post. */
const LOCAL_LINE = /^!\[([^\]]*)\]\(\s*(\.\/[^)\s]+)\s*\)\s*$/;

/**
 * A text block's words, split around the lines that are only a picture kept beside the post, so
 * the site's own picture pipeline can draw those. A line inside a code block stays code.
 */
export const splitPictures = (text: string): (string | LocalPicture)[] => {
  const out: (string | LocalPicture)[] = [];
  let words: string[] = [];
  let fenced = false;
  const flush = (): void => {
    const joined = words.join("\n").trim();
    if (joined) out.push(joined);
    words = [];
  };
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) fenced = !fenced;
    const pic = fenced ? null : LOCAL_LINE.exec(line);
    if (!pic) {
      words.push(line);
      continue;
    }
    flush();
    out.push({ alt: pic[1] as string, src: pic[2] as string });
  }
  flush();
  return out;
};

/** The pictures kept beside the posts, by their path under src/content/blog/posts. */
const BESIDE = import.meta.glob<ImageMetadata>(
  "../content/blog/posts/*/*.{png,jpg,jpeg,webp,gif}",
  { eager: true, import: "default" },
);

/**
 * A picture kept beside a post, for astro:assets.
 *
 * @param folder The post's folder under src/content/blog/posts.
 * @param src Its path in the post's words, such as `./chart.png`.
 * @throws When the post's folder has no such file.
 */
export const localPicture = (folder: string, src: string): ImageMetadata => {
  const found = BESIDE[`../content/blog/posts/${folder}/${src.slice(2)}`];
  if (!found)
    throw new ContentError(`src/content/blog/posts/${folder}/page.yaml`, [
      `no picture ${src} beside the post`,
    ]);
  return found;
};
