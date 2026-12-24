// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The checks a page document must pass beyond its schema, against its media and the site: each
 * picture or film it names is in its media record, each tag a rule names is one its pictures
 * carry, and each link to the site goes to a page that exists; no page links to the dev site,
 * and a client gallery's page links nowhere in the public site either. A problem fails the build; each
 * line names the section or block it is in. A section whose rule takes no picture is only
 * flagged, in the Site manager ({@link unmatched}).
 *
 * @module
 */

import type { Gallery } from "@markurtz/media-contract/gallery";
import { allLevels, TAG_GROUPS } from "@markurtz/media-contract/tags";
import { unmatched, type ComposeItem } from "./compose.ts";
import { galleryItem } from "./gallery.ts";
import {
  galleryPageSchema,
  isFingerprint,
  type Block,
  type GalleryPage,
  type ItemRef,
  type PageLayout,
  type Section,
} from "./schema.ts";

export { unmatched };

/** What the checks know besides the document. */
export interface Known {
  /** Every picture, film and file the page's media record has, drafts included. */
  readonly items: readonly Pick<
    ComposeItem,
    "id" | "who" | "what" | "scene" | "place" | "camera"
  >[];
  /**
   * Whether a page of the site exists, by its path with no slashes at either end
   * (`studio/albums/antarctica`). Left out, links are not checked.
   */
  readonly pageExists?: (path: string) => boolean;
  /** A client gallery's page: any link into the public or dev site is refused. */
  readonly gallery?: boolean;
}

/** The links in some Markdown: inline links, reference definitions and HTML links. */
const linksIn = (words: string | undefined): string[] =>
  [
    // No closing bracket needed: the address is read to its first `)`, space or `>`, with nothing
    // after it to fail on, so long runs of `](` read in linear time.
    ...(words ?? "").matchAll(/\]\(\s*<?([^)\s>]+)/g),
    ...(words ?? "").matchAll(/^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)>?/gm),
    ...(words ?? "").matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi),
  ].map((m) => m[1] as string);

/** The site's own hosts, and the dev site's, which no page links to. */
const SITE_HOSTS = new Set(["markurtz.com", "www.markurtz.com"]);
const DEV_HOST = "dev.markurtz.com";

/**
 * An http(s) or `//` address's host as a browser reads it: lower case, with no login, port or trailing dot,
 * so `https://x@MARKURTZ.com.:443/` is markurtz.com. Undefined for a link with no host.
 */
const hostOf = (href: string): string | undefined => {
  if (!/^(?:https?:)?\/\//i.test(href)) return undefined;
  try {
    return new URL(href, "https://base.invalid").hostname.replace(/\.$/, "");
  } catch {
    return undefined;
  }
};

/**
 * A link to this site split in two: what comes before its path (empty for a link from the root, or
 * the site's own `https://markurtz.com`) and its path from `/`. Undefined for any other link.
 */
export const siteSplit = (href: string): readonly [origin: string, path: string] | undefined => {
  if (href.startsWith("/") && !href.startsWith("//")) return ["", href];
  const host = hostOf(href);
  if (host === undefined || !SITE_HOSTS.has(host)) return undefined;
  // A link with a host starts with `//` or a scheme and `//`: its origin runs to the first `/`, `?`
  // or `#` after that.
  const after = href.indexOf("//") + 2;
  const rest = href.slice(after).search(/[/?#]/);
  const cut = rest < 0 ? href.length : after + rest;
  return [href.slice(0, cut), href.slice(cut) || "/"];
};

/** Whether a link goes to the dev site. */
export const isDevSite = (href: string): boolean => hostOf(href) === DEV_HOST;

/** A path without slashes at either end, trimmed without a regular expression. */
const trimSlashes = (path: string): string => {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === "/") start += 1;
  while (end > start && path[end - 1] === "/") end -= 1;
  return path.slice(start, end);
};

/**
 * A link's page on this site, without slashes at either end; undefined for any other link. A
 * link from the root (`/studio/…`) and one with the site's full address both count.
 */
export const sitePath = (href: string): string | undefined => {
  const host = hostOf(href);
  if (host !== undefined)
    return SITE_HOSTS.has(host)
      ? trimSlashes(new URL(href, "https://base.invalid").pathname)
      : undefined;
  if (!href.startsWith("/") || href.startsWith("//")) return undefined;
  return trimSlashes(href.split(/[?#]/, 1)[0] as string);
};

/** The words a block holds, if any. */
const wordsOf = (block: Block): string | undefined =>
  block.type === "text" || block.type === "note"
    ? block.text
    : block.type === "media"
      ? block.caption
      : undefined;

/** Says which items a media record doesn't have. */
const no = (refs: readonly ItemRef[]): string =>
  `media.yaml has no ${refs.length === 1 ? "item" : "items"} ${refs.join(", ")}`;

/** The pictures and films a block names. */
const refsOf = (block: Block): ItemRef[] => {
  const at = block.at;
  return [
    ...(at && "before" in at ? [at.before] : []),
    ...(at && "after" in at ? [at.after] : []),
    ...(block.type === "media" ? block.items : []),
  ];
};

/**
 * The problems with a page document that its schema can't see.
 *
 * @param doc The checked document: its top, intro, sections and blocks.
 * @param known Its media and, to check links, the site's pages.
 * @returns One line per problem, each naming its section, block or key; none when it's fine.
 */
export const pageIssues = (
  doc: Pick<PageLayout, "top" | "intro" | "sections" | "blocks">,
  known: Known,
): string[] => {
  const issues: string[] = [];
  const have = new Set(known.items.map((i) => i.id));
  // A pick by fingerprint waits for its picture's number: until then the page leaves it out.
  const missing = (refs: readonly ItemRef[]): ItemRef[] =>
    refs.filter((r) => !have.has(r) && (known.gallery === true || !isFingerprint(r)));
  const covers = missing(doc.top?.covers ?? []);
  if (covers.length) issues.push(`top.covers: ${no(covers)}`);

  const tags = Object.fromEntries(
    TAG_GROUPS.map((g) => [g, new Set(known.items.flatMap((i) => allLevels(i[g])))]),
  );
  const links = (where: string, words: string | undefined): void => {
    for (const href of linksIn(words)) {
      const path = sitePath(href);
      if (isDevSite(href))
        issues.push(
          known.gallery
            ? `${where}: a client gallery links nowhere in the public or dev site (${href})`
            : `${where}: the link ${href} goes to the dev site`,
        );
      if (path === undefined) continue;
      if (known.gallery)
        issues.push(`${where}: a client gallery links nowhere in the public or dev site (${href})`);
      else if (known.pageExists && !known.pageExists(path))
        issues.push(`${where}: the link ${href} goes to no page of the site`);
    }
  };
  links("intro", doc.intro);
  const places = new Set(
    known.items.flatMap((i) =>
      [i.place?.name, i.place?.town, i.place?.state, i.place?.country].filter(
        (v) => v !== undefined,
      ),
    ),
  );
  const cameras = new Set(known.items.flatMap((i) => (i.camera ? [i.camera] : [])));
  for (const s of doc.sections) {
    issues.push(...sectionIssues(s, missing, tags));
    for (const place of s.rule?.places ?? [])
      if (!places.has(place))
        issues.push(`section "${s.id}": no picture or film was taken in "${place}"`);
    for (const camera of s.rule?.camera ?? [])
      if (!cameras.has(camera))
        issues.push(`section "${s.id}": no picture or film was taken with "${camera}"`);
    links(`section "${s.id}"`, s.text);
  }
  for (const b of doc.blocks) {
    const refs = missing(refsOf(b));
    if (refs.length) issues.push(`block "${b.id}": ${no(refs)}`);
    links(`block "${b.id}"`, wordsOf(b));
  }
  return issues;
};

/** A section's problems: the pictures it names and the tags its rule asks for. */
const sectionIssues = (
  s: Section,
  missing: (refs: readonly ItemRef[]) => ItemRef[],
  tags: Record<string, ReadonlySet<string>>,
): string[] => {
  const out: string[] = [];
  const refs = missing(s.rule?.items ?? []);
  if (refs.length) out.push(`section "${s.id}": ${no(refs)}`);
  for (const group of TAG_GROUPS)
    for (const tag of s.rule?.[group] ?? [])
      if (!tags[group]?.has(tag))
        out.push(`section "${s.id}": no picture or film has the ${group} tag "${tag}"`);
  return out;
};

/**
 * A client gallery's page document, read and checked against its photos: the page when it passes
 * both, else the problems, each naming where it is.
 */
export const readGalleryPage = (
  gallery: Pick<Gallery, "page" | "photos">,
):
  | { readonly page: GalleryPage; readonly issues?: undefined }
  | { readonly page?: undefined; readonly issues: string[] } => {
  const read = galleryPageSchema.safeParse(gallery.page ?? {});
  if (!read.success)
    return {
      issues: read.error.issues.map((i) => `${i.path.join(".") || "page"}: ${i.message}`),
    };
  const issues = pageIssues(read.data, { items: gallery.photos.map(galleryItem), gallery: true });
  return issues.length > 0 ? { issues } : { page: read.data };
};
