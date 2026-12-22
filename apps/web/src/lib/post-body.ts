// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A hosted post's words (`body.md`) as its page's sections and blocks, in the order written: each
 * `## ` heading starts a section, the words between are text blocks, and a line that is only a
 * picture of the post's own media (`![A line under it](3)`, or several: `![](3, 4)`) is a media
 * block of those item numbers. A picture kept beside the post (`./chart.png`) stays in its words
 * until the media app moves it to the media host.
 *
 * @module
 */

import type { ImageMetadata } from "astro";
import type { Block, PageLayout, Section } from "@markurtz/page-format/schema";
import { ContentError } from "./content";

/** A line that is only a picture of the post's own items, by number. */
const MEDIA_LINE = /^!\[([^\]]*)\]\(\s*(\d+(?:\s*,\s*\d+)*)\s*\)\s*$/;

/** A line that starts or ends a code block. */
const FENCE = /^\s*(?:```|~~~)/;

/** A heading's id, as the site's Markdown gives it: lower case words joined by hyphens. */
export const headingId = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "section";

/**
 * A post's layout from its words.
 *
 * @param body The post's `body.md`.
 * @param page Its page document's own top and intro, which the words leave as they are.
 */
export const bodyLayout = (
  body: string,
  page: Pick<PageLayout, "top" | "intro"> = {},
): PageLayout => {
  const sections: Section[] = [];
  const blocks: Block[] = [];
  const taken = new Set<string>();
  let section: string | undefined;
  let chunk: string[] = [];
  let fenced = false;
  let n = 0;
  // A block's id says where it is: its section's, then b and its place there.
  const id = (): string => `${section ?? "words"}-b${(n += 1)}`;
  const at = (): Pick<Block, "at"> => (section ? { at: { end: section } } : {});
  const flush = (): void => {
    const text = chunk.join("\n").trim();
    chunk = [];
    if (text) blocks.push({ id: id(), type: "text", text, ...at() });
  };
  for (const line of body.split("\n")) {
    if (FENCE.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^##\s+(.+?)\s*#*\s*$/.exec(line);
    const media = fenced ? null : MEDIA_LINE.exec(line);
    if (heading) {
      flush();
      const title = heading[1] as string;
      // A second heading of the same words gets the next number, as the Markdown's ids do.
      // Ids the layout keeps for its own rows take a word more.
      const base = /^(?:day-\d+|part-.*|lead|rest)$/.test(headingId(title))
        ? `${headingId(title)}-section`
        : headingId(title);
      let sid = base;
      for (let k = 1; taken.has(sid); k += 1) sid = `${base}-${k}`;
      taken.add(sid);
      sections.push({ id: sid, title });
      section = sid;
      n = 0;
    } else if (media) {
      flush();
      const caption = (media[1] as string).trim();
      blocks.push({
        id: id(),
        type: "media",
        items: (media[2] as string).split(",").map((s) => Number(s.trim())),
        ...(caption && { caption }),
        ...at(),
      });
    } else chunk.push(line);
  }
  flush();
  return { ...page, flow: "written", sections, blocks };
};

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
    throw new ContentError(`src/content/blog/posts/${folder}/body.md`, [
      `no picture ${src} beside the post`,
    ]);
  return found;
};
