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

import { kindAt, type Kind } from "./kinds.ts";
import { ROW_WORDS, rowWord, type RowWord } from "./short.ts";
import type { Site } from "./site.ts";

export { ROW_WORDS, type RowWord };

/**
 * How a page's body is laid out:
 * - `home`: sections, each one line of words, one run of cards and its "see all".
 * - `list`: the list of every entry of its kind first, then sections of one line and a link.
 * - `lists`: sections, each one list of a kind (Professional's experience and education).
 * - `prose`: sections and words (About, Colophon, Privacy, Photo terms).
 * - `parts`: its heading and the parts it draws itself, no words (404, Link expired,
 *   Accessibility, Your photos); Toolkit adds its gear.
 * - `entry`: an entry's own page, which takes every row.
 * - `gallery`: a client gallery's page, which takes sections and words.
 */
export type BodyForm = "home" | "list" | "lists" | "prose" | "parts" | "entry" | "gallery";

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

/** The pages whose every section holds one list of a kind, and that kind. */
const LISTED: Readonly<Record<string, string>> = { professional: "experience" };

/** The plain pages whose words show. */
const PROSE = new Set(["about", "colophon", "privacy", "client terms"]);

/** The plain pages that show their heading and parts alone. */
const PARTS = new Set(["accessibility", "clients", "toolkit", "not found", "link expired"]);

/** How a kind's body is laid out. */
export const formOf = (kind: Kind): BodyForm => {
  if (kind.name === "home") return "home";
  if (kind.name === "gallery") return "gallery";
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
  readonly card: HomeCard;
  readonly words: string;
}[] = [
  { folder: "/professional/software/", kinds: ["software"], card: "software", words: "software" },
  { folder: "/professional/speaking/", kinds: ["talk"], card: "talk", words: "talks" },
  {
    folder: "/professional/research/",
    kinds: ["research"],
    card: "paper",
    words: "papers and patents",
  },
  { folder: "/lab/projects/", kinds: ["project"], card: "project", words: "projects" },
  { folder: "/studio/albums/", kinds: ["album"], card: "studio", words: "albums" },
  { folder: "/blog/posts/", kinds: ["post", "external"], card: "post", words: "posts" },
];

/** The card the site draws for a picked kind's entry. */
export type HomeCard = "software" | "talk" | "paper" | "project" | "studio" | "post";

/** The card Home draws for each kind of entry it shows. */
export const HOME_CARD: Readonly<Record<string, HomeCard>> = Object.fromEntries(
  PICKED.map((p) => [p.kinds[0] as string, p.card]),
);

/** The kinds a list of a kind's entries holds: a list of posts takes those hosted and elsewhere. */
export const listedKinds = (kind: string): readonly string[] =>
  PICKED.find((p) => p.kinds[0] === kind)?.kinds ?? [kind];

/** The kinds Home shows, in words: "software, talks, … or posts". */
export const PICKED_WORDS = `${PICKED.slice(0, -1)
  .map((p) => p.words)
  .join(", ")} or ${PICKED.at(-1)?.words ?? ""}`;

/** The run of picks an entry's address belongs to, if Home shows its kind. */
export const pickedOf = (address: string): (typeof PICKED)[number] | undefined =>
  PICKED.find((p) => address.startsWith(p.folder));

/**
 * Whether an address names a page of its own (a door), not an entry of a kind. Any address that
 * is no entry counts: the site names a door outside its menus by its key.
 */
export const isDoor = (address: string): boolean => !kindAt(address)?.folder.includes("<slug>");

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A body row's word, wherever the row writes it: the one the page's reader takes it by. */
export const wordOf = rowWord;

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

/** Whether a row is the only one under its section (a heading's section aside). */
const aloneUnder = (kind: Kind, rows: readonly unknown[], n: number): boolean => {
  let head = n;
  while (head >= 0 && wordOf(rows[head]) !== "section") head -= 1;
  if (head < 0 || (kind.heading && head === 0)) return false;
  return spanOf(rows, head) === 2;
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
      // Toolkit's sections and gear are its own to order; the other pages draw their parts alone.
      return kind.name === "toolkit" ? { moves: true, removes: true } : fixed;
    case "prose":
      if (slotRows(kind, rows).has(n)) return { moves: true, removes: false };
      // A section's last row stays: emptied, the section would take a part meant for another.
      if (kind.slots && word !== "section" && aloneUnder(kind, rows, n)) return fixed;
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
  const section = wordOf(rows[n]) === "section";
  const all = section
    ? [
        ...runsOf(rows)
          .filter((r) => r.section)
          .map((r) => r.at),
        rows.length,
      ]
    : Array.from({ length: rows.length + 1 }, (_, at) => at);
  // A row never goes under a section a page draws one of its parts under: it must stay empty.
  const slots = slotRows(kind, rows);
  const inSlot = (at: number): boolean => {
    let head = at - 1;
    while (head >= 0 && wordOf(rows[head]) !== "section") head -= 1;
    return head >= 0 && head !== n && slots.has(head);
  };
  return all.filter((at) => at >= floor && at !== n && at !== n + span && (section || !inSlot(at)));
};

/**
 * Where a new row goes: at the end of the page, or before the sections at its end that a page
 * draws its parts under, which must stay empty.
 */
export const addAt = (kind: Kind, rows: readonly unknown[]): number => {
  const slots = slotRows(kind, rows);
  let at = rows.length;
  while (at > 0 && slots.has(at - 1)) at -= 1;
  return at;
};

/** Where a run that starts at `n` and moves to `to` (a place from {@link placesOf}) starts after. */
export const landingOf = (rows: readonly unknown[], n: number, to: number): number =>
  to > n ? to - spanOf(rows, n) : to;

/** Whether every value of a `where` matches another's, key by key. */
const sameWhere = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

/** A text row's words, if it is one. */
const textOf = (row: unknown): unknown => (wordOf(row) === "text" ? valueOf(row) : undefined);

/** Why a row can't be on a page of one of the fixed forms. */
const elsewhere = (row: unknown): string => {
  const word = wordOf(row);
  return word ? `a ${word} row has no place on this page` : "a row has no place on this page";
};

/**
 * Why a page's body doesn't fit its kind, one message per row that doesn't: what each form takes
 * (see {@link BodyForm}). The site refuses to build a page with any, and the Site manager shows
 * them on the rows. An entry's own page takes every row: its rows are checked by its schema alone.
 *
 * @param kind The page's kind.
 * @param rows Its body, as written.
 * @param site The settings, for each list's filter groups.
 */
export const bodyIssues = (kind: Kind, rows: readonly unknown[], site?: Site): string[] => {
  const form = formOf(kind);
  if (form === "entry") return [];
  // A gallery's page takes sections and words, and its pictures as written when it isn't by time.
  if (form === "gallery") {
    const takes = new Set([
      "section",
      "text",
      "note",
      "place",
      ...(kind.shape.flow === "written" ? ["media"] : []),
    ]);
    return [
      ...new Set(
        rows.flatMap((row) => {
          const word = wordOf(row);
          return word === undefined || takes.has(word)
            ? []
            : [`a gallery's page has no ${word} rows`];
        }),
      ),
    ];
  }
  const issues: string[] = [];
  const runs = runsOf(rows);
  const lead = runs[0]?.section === false ? runs[0] : undefined;
  const sections = runs.filter((r) => r.section);
  const titleOf = (run: Run): string => {
    const value = valueOf(rows[run.at]);
    return typeof value === "string" ? value : "";
  };
  const under = (run: Run): unknown[] => rows.slice(run.at + 1, run.at + run.count);

  // A hand-picked run takes entries of one kind Home shows, or pages of their own.
  for (const row of rows) {
    const picks = wordOf(row) === "cards" ? picksOf(row) : undefined;
    if (!picks || picks.every(isDoor)) continue;
    const groups = new Set(picks.map((p) => pickedOf(p)));
    if (groups.size !== 1 || groups.has(undefined))
      issues.push(
        `a hand-picked run of cards takes entries of one kind Home shows: ${PICKED_WORDS}`,
      );
  }

  // A section of cards: one line before its cards, the cards, and a link after.
  const cardsSection = (run: Run): void => {
    const title = titleOf(run);
    let cards: unknown;
    let intro = false;
    let more = false;
    for (const row of under(run)) {
      const word = wordOf(row);
      const text = textOf(row);
      if (word === "cards") {
        if (cards)
          issues.push(
            `the section "${title}" has two rows of cards; give the second a section of its own`,
          );
        cards = row;
        const kindName = valueOf(row);
        if (typeof kindName === "string" && !HOME_CARD[kindName])
          issues.push(`Home has no cards for ${kindName}; it shows ${PICKED_WORDS}`);
      } else if (word === "text" && isLink(text) && cards && !more) more = true;
      else if (word === "text" && !isLink(text) && !cards && !intro) intro = true;
      else if (word === "text")
        issues.push(
          `the section "${title}" holds words this page has no place for: one line before its cards, and a link after`,
        );
      else issues.push(elsewhere(row));
    }
    if (!cards) issues.push(`the section "${title}" has no cards`);
  };

  switch (form) {
    case "home":
      for (const row of lead ? rows.slice(0, lead.count) : [])
        issues.push(
          ["text", "cards"].includes(wordOf(row) ?? "")
            ? "every row of Home sits in a section, under its heading"
            : elsewhere(row),
        );
      sections.forEach(cardsSection);
      break;
    case "list": {
      const { kind: listed, where } = LISTS[kind.name] as (typeof LISTS)[string];
      const [list, ...rest] = lead ? rows.slice(0, lead.count) : [];
      const named = isRecord(list) ? list : undefined;
      if (wordOf(list) !== "cards" || named?.["cards"] !== listed || rest.length > 0)
        issues.push(
          `a list page starts with one row of every ${listed} (cards: ${listed}), before any section`,
        );
      else {
        if (named?.["limit"] !== undefined)
          issues.push("a list page shows every entry: leave limit out");
        if (!sameWhere(named?.["where"], where))
          issues.push(
            where
              ? `this list shows the ${listed} entries where ${JSON.stringify(where)}, and its row must say so`
              : "this list shows every entry: leave where out",
          );
        const groups = site?.filters.get(listed);
        const filters = named?.["filters"];
        if (site && Array.isArray(filters))
          for (const param of filters)
            if (!groups?.has(String(param)))
              issues.push(`no ${listed} filter "${String(param)}" in site.yaml`);
      }
      for (const run of sections) {
        let intro = false;
        let more = false;
        for (const row of under(run)) {
          const text = textOf(row);
          if (wordOf(row) === "text" && isLink(text) && !more) more = true;
          else if (wordOf(row) === "text" && !isLink(text) && !intro) intro = true;
          else
            issues.push(
              `the section "${titleOf(run)}" holds more than this page shows: one line and a link`,
            );
        }
      }
      break;
    }
    case "lists": {
      const listed = LISTED[kind.name] ?? "";
      if (lead) issues.push(`each section of this page holds one ${listed} row`);
      for (const run of sections) {
        const [list, ...rest] = under(run);
        if (rest.length > 0 || !isRecord(list) || list["cards"] !== listed)
          issues.push(`each section of this page holds one ${listed} row ("${titleOf(run)}")`);
      }
      break;
    }
    default: {
      // A page of its own: its heading, its words (prose only), and its parts' sections.
      if (kind.heading && (sections.length === 0 || lead))
        issues.push("this page's first row is a section: its heading, shown in place of its title");
      const wordless = form === "parts";
      const gear = kind.name === "toolkit";
      for (const row of rows) {
        const word = wordOf(row);
        if (word === "section") continue;
        if (word === "text") {
          if (wordless)
            issues.push("this page shows no words of its own: a text row has no place on it");
        } else if (word === "cards" && kind.name === "not found" && picksOf(row)) continue;
        else if (word === "gear" && gear) continue;
        else
          issues.push(
            `${elsewhere(row)}, which shows ${wordless ? "its own parts alone" : "words"}`,
          );
      }
      const slots = slotRows(kind, rows);
      for (const run of sections) {
        if (kind.heading && run.at === 0) continue;
        if (wordless && !gear && !slots.has(run.at))
          issues.push(
            `the section "${titleOf(run)}" has no place on this page, which shows its own parts alone`,
          );
      }
      const missing = (kind.slots?.length ?? 0) - slots.size;
      if (missing > 0)
        issues.push(
          `this page draws ${(kind.slots as readonly string[]).join(", ")}, each under a section with nothing written under it; ${missing} of them have none`,
        );
    }
  }
  return [...new Set(issues)];
};
