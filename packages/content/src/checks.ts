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
import { allLinksIn, isDevSite, sitePath, siteSplit } from "./links.ts";
import {
  galleryPageSchema,
  isFingerprint,
  type Block,
  type GalleryPage,
  type ItemRef,
  type PageLayout,
  type Section,
} from "./schema.ts";

export { isDevSite, sitePath, siteSplit, unmatched };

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

/** The words a block holds, each with where it is in the block: every string that takes Markdown. */
const wordsOf = (block: Block): (readonly [where: string, words: string | undefined])[] => {
  switch (block.type) {
    case "text":
    case "note":
      return [["", block.text]];
    case "media":
      return [["", block.caption]];
    case "cards":
      return [
        [" (more)", block.more],
        ...(block.pick ?? []).map((p) => [` (${p.path})`, p.text] as const),
      ];
    case "gear":
      return [
        [" (summary)", block.summary],
        ...[...block.groups.flatMap((g) => g.items), ...(block.past ?? [])].map(
          (item) => [` (${item.name})`, item.why] as const,
        ),
      ];
    default:
      return [];
  }
};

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

/** A link's problem, by what is wrong with it. */
export type LinkProblem = "dev" | "gallery" | "missing";

/** One link that fails a page: where it is, what is wrong, and the line that says so. */
export interface LinkIssue {
  readonly kind: LinkProblem;
  readonly href: string;
  readonly line: string;
}

/** The problems with the links in some words. */
const linksWrong = (where: string, words: string | undefined, known: Known): LinkIssue[] =>
  allLinksIn(words ?? "").flatMap(({ written: href }): LinkIssue[] => {
    const found: LinkIssue[] = [];
    const inGallery = `${where}: a client gallery links nowhere in the public or dev site (${href})`;
    if (isDevSite(href))
      found.push(
        known.gallery
          ? { kind: "gallery", href, line: inGallery }
          : { kind: "dev", href, line: `${where}: the link ${href} goes to the dev site` },
      );
    const path = sitePath(href);
    if (path === undefined) return found;
    if (known.gallery) found.push({ kind: "gallery", href, line: inGallery });
    else if (known.pageExists && !known.pageExists(path))
      found.push({
        kind: "missing",
        href,
        line: `${where}: the link ${href} goes to no page of the site`,
      });
    return found;
  });

/**
 * The problems with a page's links, each with its kind, so a caller picks the ones it wants (the
 * links to no page, say) without reading the words of a message.
 *
 * @param doc The checked document.
 * @param known The site's pages, and whether the page is a client gallery's.
 */
export const linkIssues = (
  doc: Pick<PageLayout, "intro" | "sections" | "blocks">,
  known: Pick<Known, "pageExists" | "gallery">,
): LinkIssue[] => {
  const all = { ...known, items: [] };
  return [
    ...linksWrong("intro", doc.intro, all),
    ...doc.sections.flatMap((s) => linksWrong(`section "${s.id}"`, s.text, all)),
    ...doc.blocks.flatMap((b) =>
      wordsOf(b).flatMap(([part, words]) => linksWrong(`block "${b.id}"${part}`, words, all)),
    ),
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
    for (const issue of linksWrong(where, words, known)) issues.push(issue.line);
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
    for (const [part, words] of wordsOf(b)) links(`block "${b.id}"${part}`, words);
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
