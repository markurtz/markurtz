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
import { fileKey, HOME, PAGE_NAME } from "@markurtz/media-contract/records";
import { dirOf, kindAt, kindNamed } from "@markurtz/content/kinds";
import { bodyIssues, pickedOf } from "@markurtz/content/rows";
import type { Site } from "@markurtz/content/site";
import { defaultLang, ui } from "../../i18n/ui.ts";
import type { Accessibility, PageCopy, PagePart, Toolkit } from "./schema.ts";
import { KIND_DIRS, modelOf, readFolders } from "./short.ts";
import { ContentError, hostedSlug } from "./load.ts";
import { DRAFTS_SHOWN, draftFolders, namesDraft } from "./drafts.ts";

/** One of the site's own pages: its folder and its kind. */
interface OwnPage {
  readonly folder: string;
  readonly kind: string;
}

/** One of the site's own pages by its kind, in the folder its kind keeps. */
const ownPage = (kind: string): OwnPage => ({ folder: dirOf(kind), kind });

/** The site's own pages, by the name their page code reads them by. */
export const OWN_PAGES = {
  home: ownPage("home"),
  professional: ownPage("professional"),
  software: ownPage("software list"),
  research: ownPage("research list"),
  speaking: ownPage("speaking list"),
  projects: ownPage("projects list"),
  recipes: ownPage("recipes list"),
  experiments: ownPage("experiments list"),
  studio: ownPage("studio"),
  clients: ownPage("clients"),
  "client-terms": ownPage("client terms"),
  blog: ownPage("blog"),
  explainers: ownPage("explainers"),
  notes: ownPage("notes"),
  about: ownPage("about"),
  toolkit: ownPage("toolkit"),
  colophon: ownPage("colophon"),
  privacy: ownPage("privacy"),
  accessibility: ownPage("accessibility"),
  "404": ownPage("not found"),
  "link-expired": ownPage("link expired"),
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
  const page = modelOf(file, raw, kindNamed(kind), site) as unknown as Model;
  // What each kind's body takes is the Site manager's rule too: it offers only what fits.
  const body = (raw as { body?: unknown }).body;
  const issues = bodyIssues(kindNamed(kind), Array.isArray(body) ? body : [], site);
  if (issues.length > 0)
    throw new ContentError(
      file,
      issues.map((issue) => `body: ${issue}`),
    );
  return { name, file, page };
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
 * What the site reads of other pages: the key a post's cards go by, by its folder, each kind's entries, and the
 * drafts a build leaves out, by folder (none on the dev site).
 */
export interface OwnLookups {
  readonly postKey: (folder: string) => string;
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
    postKey: postKeys(root, KIND_DIRS.post),
    drafts: showDrafts ? new Set() : draftFolders(root),
    entries: (kind) => {
      const dir = KIND_DIRS[kind as keyof typeof KIND_DIRS];
      if (!dir) throw new Error(`no kind "${kind}" with entries`);
      // Posts here and elsewhere share a folder, and a list of posts takes both.
      const kinds = kind === "post" ? ["post", "external"] : [kind];
      const found =
        read.get(kind) ?? readFolders(root, dir, kinds, site, undefined, undefined, showDrafts);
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

/**
 * A hand-picked card's key, as Home's rows read it: a hosted post's slug, a post elsewhere's title,
 * any other entry's slug.
 */
const pickKey = (path: string, lookups: OwnLookups): string => {
  const slug = path.split("/").at(-1) as string;
  return path.startsWith("/blog/posts/") ? lookups.postKey(slug) : slug;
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
      // bodyIssues checked the picks are entries of one kind Home shows.
      const kind = pickedOf(b.pick[0]?.path ?? "")?.card ?? fail("no picks");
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
  const slots = [...(kind.slots ?? [])];
  for (const b of page.blocks) {
    if (b.type === "cards" && b.from) {
      // A list of every entry of a kind counts them in its kind's words.
      const nouns = b.where === undefined ? kindNamed(b.from).nouns : undefined;
      for (const [key, word] of Object.entries(nouns ?? {})) strings[key] = word;
      const groups = site.filters.get(b.from);
      for (const param of b.filters ?? []) {
        const group = groups?.get(param) ?? fail(`no ${b.from} filter "${param}"`);
        strings[`filter-${param}`] = group.name;
        if (group.chip) strings[`chip-${param}`] = group.chip;
        for (const value of group.values.values)
          (rows["filters"] ??= []).push([param, value, group.values.words[value] ?? value]);
      }
    }
    if (b.type === "cards" && b.pick && name === "404")
      rows["links"] = b.pick.map((p) => [navName(p.path), pathOf(p.path)]);
  }
  const prose: string[] = [];
  const textOf = (at: string | undefined): void => {
    for (const b of page.blocks)
      if (b.type === "text" && b.text !== undefined && b.at?.end === at) prose.push(b.text);
  };
  textOf(undefined);
  // A plain page without prose shows its heading, its parts and its gear, and no other words.
  page.sections.forEach((s, i) => {
    const empty = !page.blocks.some((b) => b.at?.end === s.id);
    if (kind.heading && i === 0) strings[HEADING] = s.title;
    else if (empty && slots.length > 0) sections[slots.shift() as string] = { title: s.title };
    else if (plain) prose.push(`## ${s.title}`);
    if (plain) textOf(s.id);
  });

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
  // Home's portrait is its first cover, a picture in its own media (`home/01`).
  const cover = (page as { readonly top?: { readonly covers?: readonly unknown[] } }).top
    ?.covers?.[0];
  if (name === "home" && typeof cover === "number") data["cover"] = fileKey(HOME, cover);
  return { data: data as PageCopy, body: prose.join("\n\n") };
};

/**
 * The key a post's cards go by, from its folder: a post hosted here by its slug (its folder's name
 * without the month), one published elsewhere by its title, read from its page.yaml.
 */
export const postKeys =
  (root: string, dir: string) =>
  (folder: string): string => {
    const file = join(root, dir, folder, PAGE_NAME);
    if (!existsSync(file)) throw new ContentError(file, ["no such post"]);
    const page = parse(readFileSync(file, "utf8")) as { title: unknown; facts?: unknown };
    const facts = page.facts && typeof page.facts === "object" ? page.facts : {};
    return "source" in facts ? String(page.title) : hostedSlug(folder);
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

/**
 * A page's prose as HTML. A page whose digest is the one the store already holds keeps the HTML
 * rendered for it, so a change to one page doesn't render every other page's prose again.
 *
 * @param kept What the store holds for the page, if anything.
 * @param digest The page's digest as read now.
 * @param render Renders the prose.
 * @returns The stored HTML, or the prose rendered now.
 */
export const keptProse = async <R>(
  kept:
    | { readonly digest?: string | number | undefined; readonly rendered?: R | undefined }
    | undefined,
  digest: string | number,
  render: () => Promise<R>,
): Promise<R> => (kept?.rendered && kept.digest === digest ? kept.rendered : render());
