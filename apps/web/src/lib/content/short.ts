// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every page folder of the content folder, read: its `page.yaml` in the short form, read into the
 * model by `@markurtz/content/short`, checked by its kind's schema (`@markurtz/content/kinds`),
 * and given to the site in the shape its pages read (`schema.ts`). The content collections
 * (`src/content.config.ts`) and the code that runs outside Astro (`files.ts`) both read through
 * here, so they see the same pages.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { PAGE_NAME } from "@markurtz/media-contract/records";
import { kindNamed, kindSchema, labelsFrom, type Kind } from "@markurtz/content/kinds";
import { problemsOf, readPage } from "@markurtz/content/short";
import { readSite, SITE_NAME, type Site } from "@markurtz/content/site";
import { ContentError } from "./load.ts";
import { DRAFTS_SHOWN, draftFolders, namesDraft } from "./drafts.ts";

/** Where each kind keeps its folders, inside the content folder. */
export const KIND_DIRS = {
  software: "professional/software",
  research: "professional/research",
  talk: "professional/speaking",
  experience: "professional/experience",
  project: "lab/projects",
  recipe: "lab/recipes",
  album: "studio/albums",
  post: "blog/posts",
} as const;

/** One page folder, read and checked. */
export interface ReadFolder {
  /** Its folder's name: the entry's slug, or a hosted post's dated folder. */
  readonly id: string;
  /** Its page.yaml, from the repo's web app (`src/content/…/page.yaml`), for messages. */
  readonly file: string;
  readonly kind: Kind;
  /** Its page as the model holds it, checked by its kind's schema. */
  readonly page: Record<string, unknown>;
}

/** The settings (`site.yaml`), read. */
export const readSiteFile = (root: string): Site => {
  const file = join(root, SITE_NAME);
  try {
    return readSite(parse(readFileSync(file, "utf8")));
  } catch (error) {
    throw new ContentError(`${root}/${SITE_NAME}`, [(error as Error).message]);
  }
};

/** The settings file as written, for its labels. */
export const siteRaw = (root: string): Record<string, unknown> =>
  (parse(readFileSync(join(root, SITE_NAME), "utf8")) ?? {}) as Record<string, unknown>;

/**
 * One page's short form, read into the model and checked by its kind's schema; any problem fails
 * with the file and the key in page.yaml.
 *
 * @param file The page.yaml, for messages.
 * @param raw The page as YAML gives it.
 * @param kind Its kind.
 * @param site The settings, for the kind's labels.
 */
export const modelOf = (
  file: string,
  raw: unknown,
  kind: Kind,
  site: Site,
): Record<string, unknown> => {
  const read = readPage(raw, kind.shape);
  const result = kindSchema(kind, labelsFrom(site)).safeParse(read.page);
  const problems = problemsOf(read, result.success ? [] : result.error.issues);
  if (problems.length > 0 || !result.success) throw new ContentError(file, problems);
  return result.data as Record<string, unknown>;
};

/**
 * Every page folder of a kind's folder, read and checked, in name order; `_` folders are
 * templates and never built. Where two kinds share a folder (posts here and elsewhere), each page
 * goes to the kind its facts name.
 *
 * @param root The content folder.
 * @param dir The kind's folder, such as `professional/software`.
 * @param kinds The kinds it holds, by the name {@link kindNamed} knows.
 * @param site The settings.
 * @param yaml How to read YAML: Astro's way, where an unquoted day is a date, when given.
 * @param drafts Whether drafts are read: on the dev site. Left out, a draft isn't read at all, and
 *   a list of addresses (a role's built, an experiment's related) leaves out any that names one.
 */
export const readFolders = (
  root: string,
  dir: string,
  kinds: readonly string[],
  site: Site,
  yaml: (text: string) => unknown = (t) => parse(t),
  drafts: boolean = DRAFTS_SHOWN,
): ReadFolder[] => {
  const at = join(root, dir);
  if (!existsSync(at)) return [];
  const hidden = drafts ? new Set<string>() : draftFolders(root);
  return readdirSync(at)
    .filter((f) => !f.startsWith("_") && existsSync(join(at, f, PAGE_NAME)))
    .toSorted()
    .flatMap((id) => {
      const file = `${root}/${dir}/${id}/${PAGE_NAME}`;
      let raw: unknown;
      try {
        raw = yaml(readFileSync(join(at, id, PAGE_NAME), "utf8"));
      } catch (error) {
        // The YAML parser throws only Errors.
        throw new ContentError(file, [(error as Error).message]);
      }
      if (hidden.has(`${dir}/${id}`)) return [];
      const facts = (raw as { facts?: Record<string, unknown> } | null)?.facts ?? {};
      // Posts here and elsewhere share a folder: one with a source was published elsewhere.
      const name = dir === KIND_DIRS.post ? ("source" in facts ? "external" : "post") : kinds[0];
      if (name === undefined || !kinds.includes(name)) return [];
      const kind = kindNamed(name);
      return [{ id, file, kind, page: withoutDrafts(modelOf(file, raw, kind, site), hidden) }];
    });
};

/** The keys whose items are addresses: a role's built list, an experiment's related list. */
const ADDRESS_LISTS = ["built", "related"] as const;

/** A page with no address in its lists that names a draft: a build skips them. */
const withoutDrafts = (
  page: Record<string, unknown>,
  hidden: ReadonlySet<string>,
): Record<string, unknown> => {
  if (hidden.size === 0) return page;
  const out = { ...page };
  for (const key of ADDRESS_LISTS) {
    const list = page[key];
    if (Array.isArray(list))
      out[key] = list.filter((a) => typeof a !== "string" || !namesDraft(a, hidden));
  }
  return out;
};

/** A year from its date, as the records read it. */
const year = (date: unknown): number => Number(String(date).slice(0, 4));

/** Keys left out when they have no value. */
const defined = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** What `built` points at today: a kind and an id, by the address's folder. */
export const BUILT_KINDS: Readonly<Record<string, string>> = {
  [KIND_DIRS.software]: "software",
  [KIND_DIRS.research]: "research",
  [KIND_DIRS.talk]: "talk",
  [KIND_DIRS.project]: "project",
};

/** A role's or a school's `built`, by kind and id. */
const builtOf = (file: string, built: unknown): { kind: string; id: string }[] | undefined =>
  Array.isArray(built)
    ? built.map((path: string) => {
        const at = path.slice(1).split("/");
        const id = at.pop() as string;
        const kind = BUILT_KINDS[at.join("/")];
        if (!kind)
          throw new ContentError(file, [
            `facts.built: ${path} is no software, paper, talk or project`,
          ]);
        return { kind, id };
      })
    : undefined;

/** A role's or a school's dates, as shown: `2019–2025`, or `2025–now` while it goes on. */
const whenOf = (p: Record<string, unknown>): string =>
  `${String(p["date"])}–${p["until"] === undefined ? "now" : String(p["until"])}`;

/** A role's or a school's titles, each with its own dates when it has them. */
const titlesOf = (titles: unknown): { title: string; when?: string }[] =>
  (titles as (string | { title: string; when?: string })[]).map((t) =>
    typeof t === "string" ? { title: t } : t,
  );

/** Whether a software entry has its logo: `src/assets/logos/<slug>-ink.svg`. */
const hasLogo = (slug: string): boolean =>
  existsSync(new URL(`../../assets/logos/${slug}-ink.svg`, import.meta.url));

/**
 * Each record kind's pages in the shape its collection's records have: a role or school, a
 * repository, a paper, a talk and a post published elsewhere. The site's schemas (`schema.ts`)
 * check the result too.
 */
export const RECORD_OF = {
  roles: ({ id, file, page: p }: ReadFolder) =>
    defined({
      order: p["order"],
      id,
      org: p["title"],
      when: whenOf(p),
      titles: titlesOf(p["titles"]),
      bullets: p["bullets"],
      built: builtOf(file, p["built"]),
    }),
  education: ({ id, file, page: p }: ReadFolder) =>
    defined({
      order: p["order"],
      id,
      org: p["title"],
      when: whenOf(p),
      titles: titlesOf(p["titles"]),
      built: builtOf(file, p["built"]),
    }),
  software: ({ id, page: p }: ReadFolder) => {
    return defined({
      order: p["order"],
      id,
      // A repository's card shows it as owner/name; one with none, its owner and title.
      owner: typeof p["repo"] === "string" ? p["repo"].split("/")[0] : p["owner"],
      name: typeof p["repo"] === "string" ? p["repo"].split("/")[1] : p["title"],
      desc: p["summary"],
      kind: p["kind"],
      role: p["role"],
      lang: p["lang"],
      year: year(p["date"]),
      status: p["status"],
      stars: p["stars"],
      tags: p["tags"],
      org: p["org"],
      size: p["priority"] === 2 ? "f" : "s",
      pin: p["pin"],
      closed: p["closed"],
      url: p["url"],
      logo: hasLogo(id) ? id : "none",
    });
  },
  research: ({ id, page: p }: ReadFolder) =>
    defined({
      order: p["order"],
      id,
      kind: p["kind"],
      pin: p["pin"],
      title: p["title"],
      authors: p["authors"],
      venue: p["venue"],
      year: year(p["date"]),
      cites: p["cites"],
      // A file of its own, by number, comes from its media record, which leads the links already.
      links: Object.entries((p["links"] ?? {}) as Record<string, string | number>).flatMap(
        ([label, url]) => (typeof url === "string" ? [{ label, url }] : []),
      ),
      tags: p["tags"],
      org: p["org"],
      result: p["result"],
    }),
  talks: ({ id, page: p }: ReadFolder) => {
    const date = String(p["date"]);
    return defined({
      order: p["order"],
      id,
      priority: p["priority"],
      title: p["title"],
      venue: p["venue"],
      year: year(date),
      month: date.length > 4 ? Number(date.slice(5, 7)) : undefined,
      yt: p["yt"],
      img: p["img"],
      event: p["event"],
      eventKind: p["eventKind"],
      tags: p["tags"],
      org: p["org"],
    });
  },
  posts: ({ page: p }: ReadFolder) => {
    const date = String(p["date"]);
    return defined({
      title: p["title"],
      date: date.length === 7 ? `${date}-01` : date,
      section: p["section"],
      sub: p["sub"],
      source: p["source"],
      url: p["url"],
      archived: p["archived"],
      monthOnly: date.length === 7 ? true : undefined,
      pin: p["pin"],
      excerpt: p["summary"],
      img: p["img"],
      read: p["read"],
      list: p["list"],
    });
  },
} as const;

/** The record collections that read from page folders, and the kinds and folders they read. */
export const RECORD_FOLDERS = {
  roles: {
    dir: KIND_DIRS.experience,
    kinds: ["experience"],
    only: (p: ReadFolder) => !p.page["school"],
  },
  education: {
    dir: KIND_DIRS.experience,
    kinds: ["experience"],
    only: (p: ReadFolder) => Boolean(p.page["school"]),
  },
  software: { dir: KIND_DIRS.software, kinds: ["software"], only: () => true },
  research: { dir: KIND_DIRS.research, kinds: ["research"], only: () => true },
  talks: { dir: KIND_DIRS.talk, kinds: ["talk"], only: () => true },
  posts: {
    dir: KIND_DIRS.post,
    kinds: ["post", "external"],
    only: (p: ReadFolder) => p.kind.name === "external",
  },
} as const;

/** A record collection that reads from page folders. */
export type FolderCollection = keyof typeof RECORD_FOLDERS;

/**
 * A page document of a kind with a page of its own (an album, a project, a recipe, a hosted post),
 * in the model's keys: the hosted post's first ran back in the keys its page reads.
 */
export const pageDocOf = ({ kind, page }: ReadFolder): Record<string, unknown> => {
  if (kind.name !== "post") return page;
  const { "first ran": firstRan, ...rest } = page;
  if (typeof firstRan !== "string") return { ...rest, lang: "en" };
  const link = /^\[([^\]]+)\]\((\S+)\)$/.exec(firstRan);
  return {
    ...rest,
    lang: "en",
    firstRan: defined({
      source: link ? link[1] : firstRan,
      date: page["date"],
      url: link ? link[2] : undefined,
    }),
  };
};
