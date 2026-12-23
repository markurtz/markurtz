// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's own pages: Home, the section and list pages, and the plain pages, each a `page.yaml` at
 * its address in the short form. Each is read into the model and given to the site's pages in the
 * shape they read (`PageCopy`): their title and summary, their sections' headings, intros and "see
 * all" links, their hand-picked cards, their filter groups (from site.yaml), their fixed words
 * (src/i18n/ui.ts, under `words.<page>.`) and their prose as Markdown. Toolkit's gear rows and
 * the accessibility statement's facts become the documents those two pages read.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { PAGE_NAME } from "@markurtz/media-contract/records";
import { kindNamed } from "@markurtz/content/kinds";
import type { Site } from "@markurtz/content/site";
import { defaultLang, ui } from "../../i18n/ui.ts";
import type { Accessibility, PageCopy, Toolkit } from "./schema.ts";
import { modelOf } from "./short.ts";
import { ContentError } from "./load.ts";

/**
 * One of the site's own pages: its folder, its kind, the sections its page reads by id (the rest of
 * its sections are prose) and whether a section's first text row is that section's intro.
 */
interface OwnPage {
  readonly folder: string;
  readonly kind: string;
  readonly copy?: readonly string[];
  readonly intro?: true;
}

/** The site's own pages, by the name their page code reads them by. */
export const OWN_PAGES = {
  home: {
    folder: "",
    kind: "home",
    copy: ["doors", "built", "stage", "pub", "made", "road", "bench"],
    intro: true,
  },
  professional: { folder: "professional", kind: "professional", copy: ["exp", "edu"] },
  software: { folder: "professional/software", kind: "software list" },
  research: { folder: "professional/research", kind: "research list" },
  speaking: { folder: "professional/speaking", kind: "speaking list" },
  projects: { folder: "lab/projects", kind: "projects list" },
  recipes: { folder: "lab/recipes", kind: "recipes list" },
  experiments: { folder: "lab/experiments", kind: "experiments list" },
  studio: { folder: "studio", kind: "studio", copy: ["kit"], intro: true },
  clients: { folder: "studio/clients", kind: "clients" },
  "client-terms": { folder: "studio/clients/terms", kind: "client terms" },
  blog: { folder: "blog", kind: "blog" },
  explainers: { folder: "blog/explainers", kind: "explainers" },
  notes: { folder: "blog/notes", kind: "notes" },
  about: { folder: "about", kind: "about", copy: ["find"] },
  toolkit: { folder: "toolkit", kind: "toolkit" },
  colophon: { folder: "colophon", kind: "colophon", copy: ["type", "build"] },
  privacy: { folder: "privacy", kind: "privacy" },
  accessibility: {
    folder: "accessibility",
    kind: "accessibility",
    copy: ["target", "testing", "limitations", "report"],
  },
  "404": { folder: "404", kind: "not found" },
  "link-expired": { folder: "link-expired", kind: "link expired" },
} as const satisfies Record<string, OwnPage>;

/** One of the site's own pages, by name. */
export type OwnPageName = keyof typeof OWN_PAGES;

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

/** A Markdown link's words: `[More software](/professional/software)` is More software. */
const linkWords = (text: string): string | undefined => /^\[([^\]]+)\]\([^)]+\)$/.exec(text)?.[1];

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

/** What the site reads of other pages: a post's title by its folder, for Home's picks. */
export interface OwnLookups {
  readonly postTitle: (folder: string) => string;
}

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
  const sections: Record<string, { title: string; intro?: string; more?: string }> = {};
  const picks: Record<string, string[]> = {};
  const rows: Record<string, string[][]> = {};
  const prose: string[] = [];
  let cards: PageCopy["cards"];

  const block = (b: Block, at: string | undefined): void => {
    const copy = at === undefined ? undefined : sections[at];
    if (b.type === "text" && b.text !== undefined) {
      const more = linkWords(b.text);
      if (copy && own.intro && copy.intro === undefined && !more) copy.intro = b.text;
      else if (copy && own.intro && more) copy.more = more;
      else prose.push(b.text);
    } else if (b.type === "cards" && b.pick) {
      if (name === "404") rows["links"] = b.pick.map((p) => [navName(p.path), pathOf(p.path)]);
      else if (at === "doors")
        cards = b.pick.map((p) => {
          const art = p.path.split("/")[1] as string;
          return {
            name: navName(p.path),
            path: pathOf(p.path),
            icon: art,
            art,
            desc: p.text ?? "",
          };
        });
      else {
        if (!copy || at === undefined)
          throw new ContentError(read.file, [
            "body: hand-picked cards here go under one of the page's own sections",
          ]);
        picks[at] = b.pick.map((p) => pickKey(p.path, lookups));
        const more = b.more === undefined ? undefined : linkWords(b.more);
        if (more) copy.more = more;
      }
    } else if (b.type === "cards" && b.from) {
      // A list of every entry of a kind counts them in its kind's words.
      const nouns = b.where === undefined ? kindNamed(b.from).nouns : undefined;
      for (const [key, word] of Object.entries(nouns ?? {})) strings[key] = word;
      const groups = site.filters.get(b.from);
      for (const param of b.filters ?? []) {
        const group = groups?.get(param);
        if (!group)
          throw new ContentError(read.file, [`body: no ${b.from} filter "${param}" in site.yaml`]);
        strings[`filter-${param}`] = group.name;
        if (group.chip) strings[`chip-${param}`] = group.chip;
        for (const value of group.values.values)
          (rows["filters"] ??= []).push([param, value, group.values.words[value] ?? value]);
      }
    }
  };

  for (const b of page.blocks) if (b.at?.end === undefined) block(b, undefined);
  for (const s of page.sections) {
    if (s.id === HEADING) strings[HEADING] = s.title;
    else if (own.copy?.includes(s.id)) sections[s.id] = { title: s.title };
    else prose.push(`## ${s.title}`);
    for (const b of page.blocks)
      if (b.at?.end === s.id) block(b, s.id in sections ? s.id : undefined);
  }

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

  const data: Record<string, unknown> = { title: page.title };
  if (page.summary !== undefined) data["lede"] = page.summary;
  if (meta !== undefined) data["meta"] = meta;
  if (action !== undefined) data["action"] = action;
  if (cards) data["cards"] = cards;
  if (Object.keys(sections).length > 0) data["sections"] = sections;
  if (Object.keys(picks).length > 0) data["picks"] = picks;
  if (Object.keys(rows).length > 0) data["rows"] = rows;
  if (Object.keys(strings).length > 0) data["strings"] = strings;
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
