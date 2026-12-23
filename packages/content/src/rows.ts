// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the body of each kind of page takes, row by row: the form its rows must follow, the rows
 * that can be added, moved or taken out, and the kinds a hand-picked run of cards may name. The
 * Site manager offers only the rows a page takes from here, and the same rules say why a row is
 * refused, so the panel and the site never disagree about a page.
 *
 * The rows are page.yaml's body as written (the short form): each row starts with its word.
 *
 * @module
 */

import { kindAt, kindNamed, type Kind } from "./kinds.ts";

/** The words a body row starts with. */
export const ROW_WORDS = [
  "section",
  "text",
  "note",
  "media",
  "place",
  "cards",
  "gear",
  "cook",
] as const;

/** What a body row is. */
export type RowWord = (typeof ROW_WORDS)[number];

/**
 * How a page's body is laid out:
 * - `home`: sections, each one line of words, one run of cards and its "see all".
 * - `list`: the list of every entry of its kind first, then sections of one line and a link.
 * - `lists`: sections, each one list of a kind (Professional's experience and education).
 * - `prose`: sections and words (About, Colophon, Privacy, Photo terms).
 * - `parts`: its heading and the parts it draws itself, no words (404, Link expired,
 *   Accessibility, Your photos); Toolkit adds its gear.
 * - `entry`: an entry's own page, which takes every row.
 */
export type BodyForm = "home" | "list" | "lists" | "prose" | "parts" | "entry";

/** The list pages: the kind each lists, and what it narrows its list to, if anything. */
export const LISTS: Readonly<
  Record<string, { readonly kind: string; readonly where?: Readonly<Record<string, unknown>> }>
> = {
  "software list": { kind: "software" },
  "research list": { kind: "research" },
  "speaking list": { kind: "talk" },
  "projects list": { kind: "project" },
  "recipes list": { kind: "recipe" },
  "experiments list": { kind: "experiment" },
  studio: { kind: "album" },
  blog: { kind: "post" },
  explainers: { kind: "post", where: { list: "explainers" } },
  notes: { kind: "post", where: { list: "notes" } },
};

/** The plain pages whose words show. */
const PROSE = new Set(["about", "colophon", "privacy", "client terms"]);

/** The plain pages that show their heading and parts alone. */
const PARTS = new Set(["accessibility", "clients", "toolkit", "not found", "link expired"]);

/** How a kind's body is laid out. */
export const formOf = (kind: Kind): BodyForm => {
  if (kind.name === "home") return "home";
  if (kind.name === "professional") return "lists";
  if (LISTS[kind.name]) return "list";
  if (PROSE.has(kind.name)) return "prose";
  if (PARTS.has(kind.name)) return "parts";
  return "entry";
};

/**
 * The kinds a hand-picked run of cards may name, as Home shows them: each kind's folder of
 * entries, its name and its entries in words. A run names entries of one of these kinds, or pages
 * of their own (the doors to the site's sections).
 */
export const PICKED: readonly {
  readonly folder: string;
  readonly kinds: readonly string[];
  readonly words: string;
}[] = [
  { folder: "/professional/software/", kinds: ["software"], words: "software" },
  { folder: "/professional/speaking/", kinds: ["talk"], words: "talks" },
  { folder: "/professional/research/", kinds: ["research"], words: "papers and patents" },
  { folder: "/lab/projects/", kinds: ["project"], words: "projects" },
  { folder: "/studio/albums/", kinds: ["album"], words: "albums" },
  { folder: "/blog/posts/", kinds: ["post", "external"], words: "posts" },
];

/** The kinds Home shows, in words: "software, talks, … or posts". */
export const PICKED_WORDS = `${PICKED.slice(0, -1)
  .map((p) => p.words)
  .join(", ")} or ${PICKED.at(-1)?.words ?? ""}`;

/** The run of picks an entry's address belongs to, if Home shows its kind. */
export const pickedOf = (address: string): (typeof PICKED)[number] | undefined =>
  PICKED.find((p) => address.startsWith(p.folder));

/** Whether an address names a page of its own (a door), not an entry. */
export const isDoor = (address: string): boolean => {
  const kind = kindAt(address);
  return kind !== undefined && !kind.folder.includes("<slug>");
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A body row's word, if it starts with one. */
export const wordOf = (row: unknown): RowWord | undefined => {
  if (!isRecord(row)) return undefined;
  const first = Object.keys(row)[0];
  return ROW_WORDS.find((w) => w === first);
};

/** A row's value under its word. */
const valueOf = (row: unknown): unknown => {
  const word = wordOf(row);
  return word && isRecord(row) ? row[word] : undefined;
};

/** The addresses a run of cards names by hand, in order; undefined for cards by rule. */
export const picksOf = (row: unknown): string[] | undefined => {
  const value = valueOf(row);
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((p): string[] => {
    if (typeof p === "string") return [p];
    if (isRecord(p)) return Object.keys(p).slice(0, 1);
    return [];
  });
};

/** Whether a text row is a lone link: a section's "see all". */
export const isLink = (text: unknown): boolean =>
  typeof text === "string" && /^\[[^\]]+\]\([^)\s]+\)$/.test(text.trim());

/**
 * The rows of a body, in runs: each section with the rows under it (until the next section), and
 * the rows before the first section as a run of their own.
 */
export interface Run {
  /** Where the run starts in the body. */
  readonly at: number;
  /** How many rows it holds, its section's heading included. */
  readonly count: number;
  /** Whether it starts with a section's heading. */
  readonly section: boolean;
}

/** A body's runs, in order. */
export const runsOf = (rows: readonly unknown[]): Run[] => {
  const runs: Run[] = [];
  rows.forEach((row, n) => {
    const section = wordOf(row) === "section";
    const last = runs.at(-1);
    if (section || !last) runs.push({ at: n, count: 1, section });
    else runs[runs.length - 1] = { ...last, count: last.count + 1 };
  });
  return runs;
};

/** How many rows a row takes with it when it moves, is copied or is taken out: a section, its rows. */
export const spanOf = (rows: readonly unknown[], n: number): number => {
  if (wordOf(rows[n]) !== "section") return 1;
  let end = n + 1;
  while (end < rows.length && wordOf(rows[end]) !== "section") end += 1;
  return end - n;
};

/** What a row of a page may do in the panel. */
export interface RowRules {
  /** It moves (with its section's rows, for a section). */
  readonly moves: boolean;
  /** It can be taken out. */
  readonly removes: boolean;
}

/** The sections a page of its own draws its parts under: written with nothing under them. */
const slotRows = (kind: Kind, rows: readonly unknown[]): Set<number> => {
  const found = new Set<number>();
  let left = kind.slots?.length ?? 0;
  rows.forEach((row, n) => {
    if (left === 0 || wordOf(row) !== "section") return;
    if (kind.heading && n === 0) return;
    if (spanOf(rows, n) === 1) {
      found.add(n);
      left -= 1;
    }
  });
  return found;
};

/**
 * What a row of a page's body may do: move, be taken out. A row the page's form needs where it
 * is (a list page's list, a heading, a part's section, a Home section's cards) stays.
 */
export const rulesOf = (kind: Kind, rows: readonly unknown[], n: number): RowRules => {
  const form = formOf(kind);
  const word = wordOf(rows[n]);
  const fixed: RowRules = { moves: false, removes: false };
  if (kind.heading && n === 0) return fixed;
  switch (form) {
    case "home":
      if (word === "section") return { moves: true, removes: true };
      // A section's line of words can go; its cards stay with it.
      return { moves: false, removes: word === "text" };
    case "list":
      if (n === 0) return fixed;
      return { moves: word === "section", removes: true };
    case "lists":
      return { moves: word === "section", removes: false };
    case "parts":
      return fixed;
    case "prose":
      if (slotRows(kind, rows).has(n)) return { moves: true, removes: false };
      return { moves: true, removes: true };
    default:
      return { moves: true, removes: true };
  }
};

/**
 * Where a row may move to: each place in the body, by its index as the body is now (the run goes
 * in before the row there; the body's length puts it last), where its run can go. A section moves
 * between sections, with its rows; any other row moves anywhere, into or out of a section. Places
 * that leave the body as it is are left out.
 */
export const placesOf = (kind: Kind, rows: readonly unknown[], n: number): number[] => {
  if (!rulesOf(kind, rows, n).moves) return [];
  const span = spanOf(rows, n);
  // A list page keeps its list first; a heading stays the first row.
  const floor = formOf(kind) === "list" || kind.heading ? 1 : 0;
  const all =
    wordOf(rows[n]) === "section"
      ? [...runsOf(rows).filter((r) => r.section).map((r) => r.at), rows.length]
      : Array.from({ length: rows.length + 1 }, (_, at) => at);
  return all.filter((at) => at >= floor && at !== n && at !== n + span);
};

/** Where a run that starts at `n` and moves to `to` (a place from {@link placesOf}) starts after. */
export const landingOf = (rows: readonly unknown[], n: number, to: number): number =>
  to > n ? to - spanOf(rows, n) : to;

/** One kind of row "+ Add" offers on a page. */
export interface Addable {
  /** Its id, as the panel names it. */
  readonly id: "section" | "words" | "text" | "note" | "cards";
  /** The rows it adds, in the short form. */
  readonly rows: (input?: string) => unknown[];
  /** Where it goes: at the end, or at the end of the section the panel is on. */
  readonly kinds?: readonly string[];
}

/**
 * The rows "+ Add" offers on a page, each as the rows it writes. Home adds a section of cards of
 * one kind (the newest three, picked by hand from there); a list page adds a section of words; a
 * page of prose adds sections and words; an entry's own page adds sections, words, notes and
 * cards. Pictures, places, gear and Cooklang are added where they are edited.
 *
 * @param kind The page's kind.
 * @param title A new section's title.
 */
export const addsOf = (kind: Kind, title = "New section"): readonly Addable[] => {
  switch (formOf(kind)) {
    case "home":
      return [
        {
          id: "cards",
          kinds: PICKED.map((p) => p.kinds[0] as string),
          rows: (k = "software") => [{ section: title }, { cards: k, limit: 3 }],
        },
      ];
    case "list":
      return [{ id: "words", rows: () => [{ section: title }, { text: "…" }] }];
    case "prose":
      return [
        { id: "section", rows: () => [{ section: title }, { text: "…" }] },
        { id: "text", rows: () => [{ text: "…" }] },
      ];
    case "entry":
      return [
        { id: "section", rows: () => [{ section: title }] },
        { id: "text", rows: () => [{ text: "…" }] },
        { id: "note", rows: () => [{ note: "…" }] },
        { id: "cards", rows: () => [{ cards: [] }] },
      ];
    default:
      return [];
  }
};

/** A kind by its name, for callers that hold the name. */
export const kindOf = (name: string): Kind => kindNamed(name);
