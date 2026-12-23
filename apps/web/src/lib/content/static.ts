// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's own pages: Home, the section and list pages, and the plain pages, each a `page.yaml` at
 * its address in the short form. Each is read into the model and given to the site's pages in the
 * shape they read (`PageCopy`): their title and summary, their rows in the order written
 * (`parts`: sections, words and cards), their filter groups (from site.yaml), their fixed words
 * (src/i18n/ui.ts, under `words.<page>.`), the headings of the parts a plain page draws itself
 * (its kind's slots) and its prose as Markdown. Toolkit's gear rows and the accessibility
 * statement's facts become the documents those two pages read.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { PAGE_NAME } from "@markurtz/media-contract/records";
import { kindAt, kindNamed } from "@markurtz/content/kinds";
import type { Site } from "@markurtz/content/site";
import { defaultLang, ui } from "../../i18n/ui.ts";
import { pickedKind, PICKED_WORDS } from "./picked.ts";
import type { Accessibility, PageCopy, PagePart, Toolkit } from "./schema.ts";
import { KIND_DIRS, modelOf, readFolders } from "./short.ts";
import { ContentError } from "./load.ts";
import { DRAFTS_SHOWN, draftFolders, namesDraft } from "./drafts.ts";

/** One of the site's own pages: its folder and its kind. */
interface OwnPage {
  readonly folder: string;
  readonly kind: string;
}

/** The site's own pages, by the name their page code reads them by. */
export const OWN_PAGES = {
  home: { folder: "", kind: "home" },
  professional: { folder: "professional", kind: "professional" },
  software: { folder: "professional/software", kind: "software list" },
  research: { folder: "professional/research", kind: "research list" },
  speaking: { folder: "professional/speaking", kind: "speaking list" },
  projects: { folder: "lab/projects", kind: "projects list" },
  recipes: { folder: "lab/recipes", kind: "recipes list" },
  experiments: { folder: "lab/experiments", kind: "experiments list" },
  studio: { folder: "studio", kind: "studio" },
  clients: { folder: "studio/clients", kind: "clients" },
  "client-terms": { folder: "studio/clients/terms", kind: "client terms" },
  blog: { folder: "blog", kind: "blog" },
  explainers: { folder: "blog/explainers", kind: "explainers" },
  notes: { folder: "blog/notes", kind: "notes" },
  about: { folder: "about", kind: "about" },
  toolkit: { folder: "toolkit", kind: "toolkit" },
  colophon: { folder: "colophon", kind: "colophon" },
  privacy: { folder: "privacy", kind: "privacy" },
  accessibility: { folder: "accessibility", kind: "accessibility" },
  "404": { folder: "404", kind: "not found" },
  "link-expired": { folder: "link-expired", kind: "link expired" },
} as const satisfies Record<string, OwnPage>;

/** One of the site's own pages, by name. */
export type OwnPageName = keyof typeof OWN_PAGES;

/** The pages that show words alone: their body is prose, and any other row fails. */
const PLAIN: ReadonlySet<string> = new Set([
  "about",
  "colophon",
  "privacy",
  "accessibility",
  "client-terms",
  "clients",
  "toolkit",
  "404",
  "link-expired",
]);

/** The plain pages that show their prose; the others show their heading and parts alone. */
const PROSE: ReadonlySet<string> = new Set(["about", "colophon", "privacy", "client-terms"]);

/** The blog's feeds, as its page lists them. */
const FEEDS = [
  ["RSS", "blog/feed.xml"],
  ["Atom", "blog/atom.xml"],
  ["JSON", "blog/feed.json"],
];

/** A section heading that is the page's own heading, in place of its title. */
const HEADING = "heading";

/** A block id the reader made from the block's place, so not one written in the file. */
const POSITIONAL = /^[a-z0-9-]+-b\d+$/;

/** A block of the model, as far as this reads it. */
interface Block {
  readonly id: string;
  readonly type: string;
  readonly at?: { readonly end?: string };
  readonly text?: string;
  readonly pick?: readonly { readonly path: string; readonly text?: string }[];
  readonly from?: string;
  readonly filters?: readonly string[];
  readonly where?: Readonly<Record<string, unknown>>;
  readonly limit?: number;
  readonly more?: string;
  readonly name?: string;
  readonly summary?: string;
  readonly hidden?: true;
  readonly groups?: readonly { readonly name: string; readonly items: readonly object[] }[];
  readonly past?: readonly object[];
}

/** A page as the model holds it, as far as this reads it. */
interface Model {
  readonly title: string;
  readonly summary?: string;
  readonly sections: readonly { readonly id: string; readonly title: string }[];
  readonly blocks: readonly Block[];
  readonly [key: string]: unknown;
}

/** One page read: its file, for messages, and its model. */
export interface OwnRead {
  readonly name: OwnPageName;
  readonly file: string;
  readonly page: Model;
}

/**
 * One of the site's own pages, read and checked by its kind's schema.
 *
 * @param root The content folder.
 * @param name The page.
 * @param site The settings.
 */
export const readOwnPage = (root: string, name: OwnPageName, site: Site): OwnRead => {
  const { folder, kind } = OWN_PAGES[name];
  const file = [root, folder, PAGE_NAME].filter(Boolean).join("/");
  if (!existsSync(file)) throw new ContentError(file, ["the page has no page.yaml"]);
  let raw: unknown;
  try {
    raw = parse(readFileSync(file, "utf8"));
  } catch (error) {
    // The YAML parser throws only Errors.
    throw new ContentError(file, [(error as Error).message]);
  }
  return { name, file, page: modelOf(file, raw, kindNamed(kind), site) as unknown as Model };
};

/** Every one of the site's own pages, read. */
export const readOwnPages = (root: string, site: Site): OwnRead[] =>
  (Object.keys(OWN_PAGES) as OwnPageName[]).map((name) => readOwnPage(root, name, site));

/** An address as the site's page code writes it: `/lab/projects` is `lab/projects/`, `/` is empty. */
const pathOf = (address: string): string => (address === "/" ? "" : `${address.slice(1)}/`);

/** The name a page goes by in the site's menus: the section its address is in. */
const navName = (address: string): string => {
  const key = `nav.${address.split("/")[1] || "home"}`;
  return (ui[defaultLang] as Record<string, string>)[key] ?? key;
};

/** A page's fixed words, from src/i18n/ui.ts. */
const wordsOf = (name: string): Record<string, string> => {
  const prefix = `words.${name}.`;
  return Object.fromEntries(
    Object.entries(ui[defaultLang])
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => [key.slice(prefix.length), value]),
  );
};

/** One entry of a kind, as a list row narrows them: its folder's name and its page. */
export interface OwnEntry {
  readonly id: string;
  readonly page: Readonly<Record<string, unknown>>;
}

/**
 * What the site reads of other pages: a post's title by its folder, each kind's entries, and the
 * drafts a build leaves out, by folder (none on the dev site).
 */
export interface OwnLookups {
  readonly postTitle: (folder: string) => string;
  readonly entries: (kind: string) => readonly OwnEntry[];
  readonly drafts?: ReadonlySet<string>;
}

/**
 * What the site's own pages read of other pages, from the content folder.
 *
 * @param root The content folder.
 * @param site The settings.
 * @param showDrafts Whether drafts are shown: on the dev site.
 */
export const ownLookups = (
  root: string,
  site: Site,
  showDrafts: boolean = DRAFTS_SHOWN,
): OwnLookups => {
  const read = new Map<string, readonly OwnEntry[]>();
  return {
    postTitle: postTitles(root, KIND_DIRS.post),
    drafts: showDrafts ? new Set() : draftFolders(root),
    entries: (kind) => {
      const dir = KIND_DIRS[kind as keyof typeof KIND_DIRS];
      if (!dir) throw new Error(`no kind "${kind}" with entries`);
      // Posts here and elsewhere share a folder, and a list of posts takes both.
      const kinds = kind === "post" ? ["post", "external"] : [kind];
      const found = read.get(kind) ?? readFolders(root, dir, kinds, site);
      read.set(kind, found);
      return found;
    },
  };
};

/** Whether an entry's facts give what a `where` asks for. */
const matches = (
  page: Readonly<Record<string, unknown>>,
  where: Readonly<Record<string, unknown>>,
) =>
  Object.entries(where).every(([key, want]) => {
    const value = page[key];
    if (typeof want === "boolean") return Boolean(value) === want;
    const wanted = Array.isArray(want) ? want : [want];
    const has = Array.isArray(value) ? value : [value];
    return wanted.some((w) => has.includes(w));
  });

/** A lone Markdown link as a "see all" link: `[More software](/professional/software)`. */
const moreOf = (text: string | undefined): [string, string] | undefined => {
  const link = text === undefined ? undefined : /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(text);
  if (!link) return undefined;
  const [address, hash] = (link[2] as string).split("#");
  const path = address?.startsWith("/") ? pathOf(address) : (address as string);
  return [hash === undefined ? path : `${path}#${hash}`, link[1] as string];
};

/** A hand-picked card's key, as Home's rows read it: a post's title, any other entry's slug. */
const pickKey = (path: string, lookups: OwnLookups): string => {
  const slug = path.split("/").at(-1) as string;
  return path.startsWith("/blog/posts/") ? lookups.postTitle(slug) : slug;
};

/**
 * One of the site's own pages in the shape its page code reads, with its prose as Markdown.
 *
 * @param read The page, read.
 * @param site The settings, for its filter groups and label words.
 * @param lookups What it reads of other pages.
 */
export const copyOf = (
  read: OwnRead,
  site: Site,
  lookups: OwnLookups,
): { data: PageCopy; body: string } => {
  const { name, page } = read;
  const own: OwnPage = OWN_PAGES[name];
  const strings: Record<string, string> = {};
  const sections: Record<string, { title: string }> = {};
  const rows: Record<string, string[][]> = {};

  const parts: PagePart[] = [];
  const fail = (problem: string): never => {
    throw new ContentError(read.file, [`body: ${problem}`]);
  };
  const partOf = (b: Block): PagePart => {
    if (b.type === "text" && b.text !== undefined) {
      const more = moreOf(b.text);
      return more ? { row: "text", text: b.text, more } : { row: "text", text: b.text };
    }
    const more = moreOf(b.more);
    if (b.type === "cards" && b.pick) {
      // A build skips a pick that names a draft.
      const picked = b.pick.filter((p) => !namesDraft(p.path, lookups.drafts ?? new Set()));
      const pages = b.pick.filter((p) => !kindAt(p.path)?.folder.endsWith("<slug>"));
      if (pages.length === b.pick.length)
        return {
          row: "pages",
          cards: picked.map((p) => {
            const art = p.path.split("/")[1] || "home";
            return {
              name: navName(p.path),
              path: pathOf(p.path),
              icon: art,
              art,
              desc: p.text ?? navName(p.path),
            };
          }),
        };
      const kinds = new Set(b.pick.map((p) => pickedKind(p.path)));
      const [kind] = kinds;
      if (kinds.size !== 1 || kind === undefined)
        return fail(
          `a hand-picked run of cards takes entries of one kind Home shows: ${PICKED_WORDS}`,
        );
      return {
        row: "picks",
        kind,
        keys: picked.map((p) => pickKey(p.path, lookups)),
        ...(more && { more }),
      };
    }
    if (b.type === "cards" && b.from) {
      const where = b.where;
      return {
        row: "list",
        kind: b.from,
        ...(where && {
          where,
          only: lookups
            .entries(b.from)
            .filter((e) => matches(e.page, where))
            // A list of posts names each by the key its cards go by, as a hand-picked one does.
            .map((e) => (b.from === "post" ? pickKey(`/blog/posts/${e.id}`, lookups) : e.id)),
        }),
        ...(b.limit !== undefined && { limit: b.limit }),
        ...(more && { more }),
      };
    }
    return fail(`a ${b.type} row has no place on this page`);
  };
  const blockParts = (b: Block): void => {
    // Toolkit's gear rows and a page's own sections are read where its page draws them.
    if (b.type !== "gear") parts.push(partOf(b));
  };
  for (const b of page.blocks) if (b.at?.end === undefined) blockParts(b);
  for (const s of page.sections) {
    parts.push({ row: "section", id: s.id, title: s.title });
    for (const b of page.blocks) if (b.at?.end === s.id) blockParts(b);
  }

  // The words and parts a page of its own draws itself: its heading, the sections its kind fills
  // with its facts (each written with nothing under it), and its prose.
  const kind = kindNamed(own.kind);
  const plain = PLAIN.has(name);
  const [first] = page.sections;
  const leads = page.blocks.some((b) => b.at?.end === undefined);
  if (kind.heading && (!first || leads))
    fail("this page's first row is a section: its heading, shown in place of its title");
  const slots = [...(kind.slots ?? [])];
  for (const b of page.blocks) {
    if (b.type === "cards" && b.from) {
      // A list of every entry of a kind counts them in its kind's words.
      const nouns = b.where === undefined ? kindNamed(b.from).nouns : undefined;
      for (const [key, word] of Object.entries(nouns ?? {})) strings[key] = word;
      const groups = site.filters.get(b.from);
      for (const param of b.filters ?? []) {
        const group = groups?.get(param) ?? fail(`no ${b.from} filter "${param}" in site.yaml`);
        strings[`filter-${param}`] = group.name;
        if (group.chip) strings[`chip-${param}`] = group.chip;
        for (const value of group.values.values)
          (rows["filters"] ??= []).push([param, value, group.values.words[value] ?? value]);
      }
    }
    if (b.type === "cards" && b.pick && name === "404")
      rows["links"] = b.pick.map((p) => [navName(p.path), pathOf(p.path)]);
    else if (plain && b.type !== "text" && !(b.type === "gear" && name === "toolkit"))
      fail(`a ${b.type} row has no place on this page, which shows words`);
  }
  const prose: string[] = [];
  const textOf = (at: string | undefined): void => {
    for (const b of page.blocks)
      if (b.type === "text" && b.text !== undefined && b.at?.end === at) prose.push(b.text);
  };
  textOf(undefined);
  // A plain page without prose shows its heading, its parts and its gear, and no other words.
  const wordless = plain && !PROSE.has(name);
  if (wordless && page.blocks.some((b) => b.type === "text"))
    fail("this page shows no words of its own: a text row has no place on it");
  page.sections.forEach((s, i) => {
    const empty = !page.blocks.some((b) => b.at?.end === s.id);
    if (kind.heading && i === 0) strings[HEADING] = s.title;
    else if (empty && slots.length > 0) sections[slots.shift() as string] = { title: s.title };
    else if (wordless && name !== "toolkit")
      fail(`the section "${s.title}" has no place on this page, which shows its own parts alone`);
    else if (plain) prose.push(`## ${s.title}`);
    if (plain) textOf(s.id);
  });
  if (slots.length > 0)
    fail(
      `this page draws ${(kind.slots as readonly string[]).join(", ")}, each under a section with nothing written under it; ${slots.length} of them have none`,
    );

  const words = wordsOf(name);
  const { action, meta, what, why, long, ...rest } = words;
  Object.assign(strings, rest);
  if (name === "recipes") {
    // A recipe shows its course and group in the words the list uses.
    const course = site.filters.get("recipe")?.get("course")?.values;
    const group = site.labels.get("recipes.group");
    for (const list of [course, group])
      for (const value of list?.values ?? []) strings[value] = list?.words[value] ?? value;
  }
  if (what !== undefined && why !== undefined && long !== undefined)
    rows["head"] = [[what, why, long]];
  if (name === "blog") rows["feeds"] = FEEDS;
  for (const key of ["faces", "swatches", "build", "collected"])
    if (Array.isArray(page[key])) rows[key] = page[key] as string[][];

  const data: Record<string, unknown> = { title: page.title, file: read.file };
  if (page.summary !== undefined) data["lede"] = page.summary;
  if (meta !== undefined) data["meta"] = meta;
  if (action !== undefined) data["action"] = action;
  if (Object.keys(sections).length > 0) data["sections"] = sections;
  if (Object.keys(rows).length > 0) data["rows"] = rows;
  if (Object.keys(strings).length > 0) data["strings"] = strings;
  data["parts"] = parts;
  return { data: data as PageCopy, body: prose.join("\n\n") };
};

/** A post's title by its folder, read from its page.yaml. */
export const postTitles =
  (root: string, dir: string) =>
  (folder: string): string => {
    const file = join(root, dir, folder, PAGE_NAME);
    if (!existsSync(file)) throw new ContentError(file, ["no such post"]);
    return String((parse(readFileSync(file, "utf8")) as { title: unknown }).title);
  };

/** A gear item as Toolkit reads it. */
type ToolkitItem = Toolkit["sections"][number]["cards"][number]["groups"][number]["items"][number];

/**
 * Toolkit's page as the document its page reads: each section a group of the page, each gear row
 * a kind of gear, its past gear the kind's last sub-group.
 */
export const toolkitOf = (read: OwnRead): Toolkit => {
  const { page } = read;
  const past = ui[defaultLang]["words.toolkit.past"];
  return {
    updated: String(page["updated"]),
    sections: page.sections.map((s) => ({
      id: s.id,
      name: s.title,
      cards: page.blocks
        .filter((b) => b.at?.end === s.id && b.type === "gear")
        .map((b) => {
          const card: Toolkit["sections"][number]["cards"][number] = {
            id: POSITIONAL.test(b.id) ? headingOf(b.name as string) : b.id,
            name: b.name as string,
            summary: b.summary as string,
            groups: [
              ...(b.groups ?? []).map((g) => ({ name: g.name, items: g.items as ToolkitItem[] })),
              ...(b.past
                ? [{ name: past, past: true as const, items: b.past as ToolkitItem[] }]
                : []),
            ],
          };
          if (b.hidden) card.hidden = b.hidden;
          return card;
        }),
    })),
  };
};

/** A kind of gear's link, made from its name as a section's is. */
const headingOf = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

/** The accessibility statement as the document its page reads. */
export const accessibilityOf = (read: OwnRead): Accessibility => {
  const p = read.page as unknown as Record<string, unknown>;
  return {
    reviewed: p["reviewed"],
    lede: p["summary"],
    target: p["target"],
    testing: p["testing"],
    limitations: p["limitations"],
    report: p["report"],
    issue: p["issue"],
  } as Accessibility;
};
