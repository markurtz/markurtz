// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The checks a page document must pass beyond its schema, against its media and the site: each
 * picture or film it names is in its media record, each tag a rule names is one its pictures
 * carry, and each link to the site goes to a page that exists. A problem fails the build; each
 * line names the section or block it is in. A section whose rule takes no picture is only
 * flagged, in the media app ({@link unmatched}).
 *
 * @module
 */

import { allLevels, TAG_GROUPS } from "@markurtz/media-contract/tags";
import { unmatched, type ComposeItem } from "./compose.ts";
import type { Block, ItemRef, PageLayout, Section } from "./schema.ts";

export { unmatched };

/** What the checks know besides the document. */
export interface Known {
  /** Every picture, film and file the page's media record has, drafts included. */
  readonly items: readonly Pick<ComposeItem, "id" | "who" | "what" | "scene">[];
  /**
   * Whether a page of the site exists, by its path with no slashes at either end
   * (`studio/albums/antarctica`). Left out, links are not checked.
   */
  readonly pageExists?: (path: string) => boolean;
}

/** The Markdown links in some words: their addresses. */
const linksIn = (words: string | undefined): string[] =>
  [...(words ?? "").matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)].map(
    (m) => m[1] as string,
  );

/** A link's page on this site, without slashes at either end; undefined for any other link. */
export const sitePath = (href: string): string | undefined => {
  if (!href.startsWith("/") || href.startsWith("//")) return undefined;
  return href.replace(/[?#].*$/, "").replace(/^\/+|\/+$/g, "");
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
  const missing = (refs: readonly ItemRef[]): ItemRef[] => refs.filter((r) => !have.has(r));
  const covers = missing(doc.top?.covers ?? []);
  if (covers.length) issues.push(`top.covers: ${no(covers)}`);

  const tags = Object.fromEntries(
    TAG_GROUPS.map((g) => [g, new Set(known.items.flatMap((i) => allLevels(i[g])))]),
  );
  const links = (where: string, words: string | undefined): void => {
    if (!known.pageExists) return;
    for (const href of linksIn(words)) {
      const path = sitePath(href);
      if (path !== undefined && !known.pageExists(path))
        issues.push(`${where}: the link ${href} goes to no page of the site`);
    }
  };
  links("intro", doc.intro);
  for (const s of doc.sections) {
    issues.push(...sectionIssues(s, missing, tags));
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
  const refs = missing(s.rule.items ?? []);
  if (refs.length) out.push(`section "${s.id}": ${no(refs)}`);
  for (const group of TAG_GROUPS)
    for (const tag of s.rule[group] ?? [])
      if (!tags[group]?.has(tag))
        out.push(`section "${s.id}": no picture or film has the ${group} tag "${tag}"`);
  return out;
};
