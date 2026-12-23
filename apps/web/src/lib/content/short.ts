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
 * @param failed When given, a page that fails its check is handed to it and left out, rather
 *   than failing the whole kind: the dev server's way, so one bad page costs only that page.
 * @param drafts Whether drafts are read: on the dev site. Left out, a draft isn't read at all, and
 *   a list of addresses (a role's built, an experiment's related) leaves out any that names one.
 */
export const readFolders = (
  root: string,
  dir: string,
  kinds: readonly string[],
  site: Site,
  yaml: (text: string) => unknown = (t) => parse(t),
  failed?: (error: ContentError, id: string) => void,
  drafts: boolean = DRAFTS_SHOWN,
): ReadFolder[] => {
  const at = join(root, dir);
  if (!existsSync(at)) return [];
  const hidden = drafts ? new Set<string>() : draftFolders(root);
  return readdirSync(at)
    .filter((f) => !f.startsWith("_") && existsSync(join(at, f, PAGE_NAME)))
    .toSorted()
    .flatMap((id): ReadFolder[] => {
      if (hidden.has(`${dir}/${id}`)) return [];
      if (!failed) return readFolder(root, dir, kinds, site, yaml, id, hidden);
      try {
        return readFolder(root, dir, kinds, site, yaml, id, hidden);
      } catch (error) {
        if (!(error instanceof ContentError)) throw error;
        failed(error, id);
        return [];
      }
    });
};

/** One page folder of a kind's folder, read and checked; none when it holds another kind. */
const readFolder = (
  root: string,
  dir: string,
  kinds: readonly string[],
  site: Site,
  yaml: (text: string) => unknown,
  id: string,
  hidden: ReadonlySet<string>,
): ReadFolder[] => {
  const at = join(root, dir);
  const file = `${root}/${dir}/${id}/${PAGE_NAME}`;
  let raw: unknown;
  try {
    raw = yaml(readFileSync(join(at, id, PAGE_NAME), "utf8"));
  } catch (error) {
    // The YAML parser throws only Errors.
    throw new ContentError(file, [(error as Error).message]);
  }
  const facts = (raw as { facts?: Record<string, unknown> } | null)?.facts ?? {};
  // Posts here and elsewhere share a folder: one with a source was published elsewhere.
  const name = dir === KIND_DIRS.post ? ("source" in facts ? "external" : "post") : kinds[0];
  if (name === undefined || !kinds.includes(name)) return [];
  const kind = kindNamed(name);
  return [{ id, file, kind, page: withoutDrafts(modelOf(file, raw, kind, site), hidden) }];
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

/** Keys left out when they have no value. */
const defined = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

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

/** One record of a collection: its page as the model holds it, with its folder's name as its id. */
export const recordOf = (folder: ReadFolder): Record<string, unknown> => ({
  ...folder.page,
  id: folder.id,
});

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
