// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The rows of one of the site's own pages (`PageCopy.parts`, in the order its page.yaml writes
 * them), grouped the way its page draws them: each section with what follows it, and the words
 * and cards a section on Home or a list page shows. A row a page has no place for fails the build,
 * naming the page, rather than vanishing.
 *
 * @module
 */

import type { HomeKind } from "../cards.ts";
import type { PagePart } from "./schema.ts";

/** One section of a page: its heading and the rows under it. */
export interface PartSection {
  readonly id: string;
  readonly title: string;
  readonly parts: readonly PagePart[];
}

/** A page's rows: those before its first section, then each section. */
export interface PartGroups {
  readonly lead: readonly PagePart[];
  readonly sections: readonly PartSection[];
}

/** A row that isn't a section's heading. */
type Row = Exclude<PagePart, { row: "section" }>;

/** A page's rows, grouped under their sections. */
export const groupParts = (parts: readonly PagePart[]): PartGroups => {
  const lead: Row[] = [];
  const sections: { id: string; title: string; parts: Row[] }[] = [];
  for (const part of parts)
    if (part.row === "section") sections.push({ id: part.id, title: part.title, parts: [] });
    else (sections.at(-1)?.parts ?? lead).push(part);
  return { lead, sections };
};

/** A row of cards: pages of their own, hand-picked entries, or every entry of a kind. */
export type CardsPart = Extract<PagePart, { row: "pages" | "picks" | "list" }>;

/** A section of cards, as Home and the list pages show it: its intro, its cards, its "see all". */
export interface CardsSection {
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  readonly cards: CardsPart;
  readonly more?: readonly [string, string];
}

/**
 * A section that shows one row of cards: words before the cards are its intro, and a lone link
 * after them, or the cards' own `more`, is its "see all".
 *
 * @param page The page's page.yaml, for messages.
 * @param section The section.
 * @throws When the section holds anything else: more words, a second row of cards, or none.
 */
export const cardsSection = (page: string, section: PartSection): CardsSection => {
  let intro: string | undefined;
  let cards: CardsPart | undefined;
  let more: readonly [string, string] | undefined;
  const fail = (what: string): never => {
    throw new Error(`${page}: the section "${section.title}" ${what}`);
  };
  for (const part of section.parts)
    if (part.row === "text" && part.more && cards) more = part.more;
    else if (part.row === "text" && !part.more && !cards && intro === undefined) intro = part.text;
    else if (part.row === "pages" || part.row === "picks" || part.row === "list") {
      if (cards) fail("has two rows of cards; give the second a section of its own");
      cards = part;
      more = part.row === "pages" ? undefined : part.more;
    } else
      fail("holds words this page has no place for: one line before its cards, and a link after");
  if (!cards) return fail("has no cards");
  return {
    id: section.id,
    title: section.title,
    cards,
    ...(intro !== undefined && { intro }),
    ...(more && { more }),
  };
};

/** The kind of Home card a hand-picked entry's address names, by the folder its kind keeps. */
export const PICKED: readonly (readonly [folder: string, kind: HomeKind, words: string])[] = [
  ["/professional/software/", "software", "software"],
  ["/professional/speaking/", "talk", "talks"],
  ["/professional/research/", "paper", "papers and patents"],
  ["/lab/projects/", "project", "projects"],
  ["/studio/albums/", "studio", "albums"],
  ["/blog/posts/", "post", "posts"],
];

/** The kinds Home shows, in words: "software, talks, … or posts". */
export const PICKED_WORDS = `${PICKED.slice(0, -1)
  .map(([, , words]) => words)
  .join(", ")} or ${PICKED.at(-1)?.[2] ?? ""}`;

/** The Home card an entry's address shows as, if Home has one. */
export const pickedKind = (address: string): HomeKind | undefined =>
  PICKED.find(([folder]) => address.startsWith(folder))?.[1];

/** The kind of Home card each kind of entry shows as. */
export const HOME_KIND: Readonly<Record<string, HomeKind>> = {
  software: "software",
  talk: "talk",
  research: "paper",
  project: "project",
  album: "studio",
  post: "post",
};

/** A section of words, as a list page shows it under its list: one line, and a "see all". */
export interface TextSection {
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  readonly more?: readonly [string, string];
}

/**
 * A section of words: its first words are its line, and a lone link its "see all".
 *
 * @param page The page's page.yaml, for messages.
 * @param section The section.
 * @throws When it holds anything else.
 */
export const textSection = (page: string, section: PartSection): TextSection => {
  let intro: string | undefined;
  let more: readonly [string, string] | undefined;
  for (const part of section.parts)
    if (part.row === "text" && part.more && !more) more = part.more;
    else if (part.row === "text" && !part.more && intro === undefined) intro = part.text;
    else
      throw new Error(
        `${page}: the section "${section.title}" holds more than this page shows: one line and a link`,
      );
  return {
    id: section.id,
    title: section.title,
    ...(intro !== undefined && { intro }),
    ...(more && { more }),
  };
};

/** A list row. */
export type ListPart = Extract<PagePart, { row: "list" }>;

/**
 * A list page's rows: its list of every entry of its kind first, then sections of words.
 *
 * @param page The page's page.yaml, for messages.
 * @param parts Its rows.
 * @param kind The kind it lists.
 * @param where What the page narrows its list by itself, if anything.
 * @throws When the page has no such list, narrows it some other way, or holds other rows.
 */
export const listParts = (
  page: string,
  parts: readonly PagePart[],
  kind: string,
  where?: Readonly<Record<string, unknown>>,
): { readonly list: ListPart; readonly sections: readonly TextSection[] } => {
  const { lead, sections } = groupParts(parts);
  const [list, ...rest] = lead;
  const fail = (what: string): never => {
    throw new Error(`${page}: ${what}`);
  };
  if (list?.row !== "list" || list.kind !== kind || rest.length > 0)
    return fail(
      `a list page starts with one row of every ${kind} (cards: ${kind}), before any section`,
    );
  if (list.limit !== undefined) fail("a list page shows every entry: leave limit out");
  if (JSON.stringify(list.where ?? {}) !== JSON.stringify(where ?? {}))
    fail(
      where
        ? `this list shows the ${kind} entries where ${JSON.stringify(where)}, and its row must say so`
        : "this list shows every entry: leave where out",
    );
  return { list, sections: sections.map((s) => textSection(page, s)) };
};

/**
 * Home's sections: every row sits in a section of cards, and a list row names a kind Home has
 * cards for.
 *
 * @param file Home's page.yaml, for messages.
 * @throws When a row comes before the first section, or a section can't be drawn.
 */
export const homeSections = (
  parts: readonly PagePart[],
  file = "page.yaml",
): readonly CardsSection[] => {
  const { lead, sections } = groupParts(parts);
  if (lead.length > 0)
    throw new Error(`${file}: every row of Home sits in a section, under its heading`);
  return sections.map((section) => {
    const cards = cardsSection(file, section);
    if (cards.cards.row === "list" && !HOME_KIND[cards.cards.kind])
      throw new Error(
        `${file}: Home has no cards for ${cards.cards.kind}; it shows ${PICKED_WORDS}`,
      );
    return cards;
  });
};

/**
 * A page whose every section holds one list of a kind, such as Professional's experience.
 *
 * @param page The page's page.yaml, for messages.
 * @param parts Its rows.
 * @param kind The kind each section lists.
 * @throws When a row comes before the first section, or a section holds anything else.
 */
export const listSections = (
  page: string,
  parts: readonly PagePart[],
  kind: string,
): readonly (PartSection & { readonly list: ListPart })[] => {
  const { lead, sections } = groupParts(parts);
  return sections.map((section) => {
    const [list, ...rest] = section.parts;
    if (lead.length > 0 || rest.length > 0 || list?.row !== "list" || list.kind !== kind)
      throw new Error(
        `${page}: each section of this page holds one ${kind} row ("${section.title}")`,
      );
    return { id: section.id, title: section.title, parts: section.parts, list };
  });
};
