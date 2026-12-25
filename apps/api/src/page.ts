// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The share page: the site's own empty share page (`/s/`), with this share's preview tags in its
 * head. Rewritten as it streams through, by element and attribute, so no text in the page can be
 * mistaken for a tag or a link.
 *
 * @module
 */

import { CROP, SIZES } from "@markurtz/media-contract/gallery";
import { OWNER } from "@markurtz/media-contract/files";

/** What a chat app shows when the link is pasted, and the tab and bookmark show. */
export interface Preview {
  readonly title: string;
  readonly description: string;
  /** The picture's whole address. */
  readonly image: string;
  /** What the picture shows, in words. */
  readonly alt: string;
}

/**
 * The site's tags about the empty page, which this share's replace. The site's page already sends
 * no referrer and loads no visit counter; both are taken out here too, so the token in this page's
 * address can never leave in a referrer or a page count whatever the site's page carries.
 */
const REPLACED = [
  "title",
  'meta[name="description"]',
  'meta[property^="og:"]',
  'meta[name^="twitter:"]',
  'meta[name="robots"]',
  'meta[name="referrer"]',
  "script[data-cf-beacon]",
];

const escapeAttr = (text: string): string =>
  text.replace(
    /[&"<>]/g,
    (ch) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[ch] as string,
  );

/**
 * "12 photos from Alex and Sam", "1 film from …" or "12 photos and films from …", or the same
 * for the whole gallery.
 *
 * @param count How many photos and films the share shows.
 * @param films How many of those are films.
 */
export const describeShare = (
  title: string,
  count: number,
  films: number,
  whole: boolean,
): string => {
  if (whole) return `The whole gallery from ${title}`;
  const one = count === 1;
  const what =
    films === 0
      ? one
        ? "photo"
        : "photos"
      : films === count
        ? one
          ? "film"
          : "films"
        : "photos and films";
  return `${count} ${what} from ${title}`;
};

/**
 * The page for one share.
 *
 * @param shell The site's `/s/` page. Its links that climb one folder (`../`) mean the site's
 *   root there; they are written from the root (`/`), so they hold at `/s/<token>` however an
 *   address is read, with a slash after it or without.
 */
export const sharePage = (shell: Response, preview: Preview): Response => {
  const tags = [
    `<title>${escapeAttr(`${preview.title} · ${OWNER}`)}</title>`,
    `<meta name="description" content="${escapeAttr(preview.description)}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${escapeAttr(OWNER)}">`,
    `<meta property="og:title" content="${escapeAttr(preview.title)}">`,
    `<meta property="og:description" content="${escapeAttr(preview.description)}">`,
    `<meta property="og:image" content="${escapeAttr(preview.image)}">`,
    `<meta property="og:image:type" content="${SIZES.crop.type}">`,
    `<meta property="og:image:width" content="${CROP.width}">`,
    `<meta property="og:image:height" content="${CROP.height}">`,
    `<meta property="og:image:alt" content="${escapeAttr(preview.alt)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="robots" content="noindex">',
  ].join("");
  const rewriter = new HTMLRewriter().on("*", {
    element(el) {
      // Copied first: the runtime stops an iteration whose element changes.
      for (const [name, value] of [...el.attributes] as unknown as [string, string][])
        if (value.startsWith("../")) el.setAttribute(name, value.slice("..".length));
    },
  });
  for (const selector of REPLACED)
    rewriter.on(selector, {
      element(el) {
        el.remove();
      },
    });
  rewriter.on("head", {
    element(el) {
      // First in the head, so it holds before anything else the page loads.
      el.prepend('<meta name="referrer" content="no-referrer">', { html: true });
      el.append(tags, { html: true });
    },
  });
  const headers = new Headers(shell.headers);
  headers.set("cache-control", "private, no-store");
  headers.delete("content-length");
  headers.delete("etag");
  return rewriter.transform(new Response(shell.body, { status: 200, headers }));
};
