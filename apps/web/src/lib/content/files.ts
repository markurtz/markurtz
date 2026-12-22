// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reads `src/content/` the way the content collections do, for code that runs outside Astro: the
 * README generator and the tests. `src/content.config.ts` uses the same parsers and schemas, so
 * both see the same records.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { parse } from "yaml";
import type { z } from "zod";

import {
  pageSchema,
  type AlbumPage,
  type ExternalPost,
  type HostedPage,
  type ProjectPage,
  type PageCopy,
  accessibilitySchema,
  DOCUMENTS,
  labelsSchema,
  photosSchema,
  RECORDS,
  schemasFor,
  toolkitSchema,
  type DocumentCollection,
  type Labels,
  type MediaRecord,
  type RecordCollection,
} from "./schema.ts";
import {
  PAGE_NAME,
  pathOfFolder,
  RECORD_NAME,
  recordSchema,
} from "@markurtz/media-contract/records";
import { albumRecords, BODY_NAME, hostedPost, PAGE_DIRS, pagesOf, projectRecord } from "./pages.ts";
import { SITE_NAME } from "@markurtz/page-format/site";
import {
  pageDocOf,
  readFolders,
  readSiteFile,
  RECORD_FOLDERS,
  RECORD_OF,
  siteRaw,
  type FolderCollection,
} from "./short.ts";
import {
  assemble,
  ContentError,
  mergePosts,
  POSTS_DIR,
  type Collections,
  type Content,
  type Entry,
} from "./load.ts";

/** The content folder, relative to the repo. */
export const CONTENT_DIR = "src/content";

/** The parser for a single-document file, such as `toolkit.yaml`: one entry, named after the file. */
export const documentEntry =
  (name: DocumentCollection) =>
  (text: string): Record<string, Record<string, unknown>> => ({
    [name]: parse(text) as Record<string, unknown>,
  });

/** The schema of each single-document collection. */
export const DOCUMENT_SCHEMAS = {
  labels: labelsSchema,
  toolkit: toolkitSchema,
  accessibility: accessibilitySchema,
  photos: photosSchema,
} as const satisfies Record<DocumentCollection, z.ZodType>;

/** The labels (site.yaml's `labels`), which the record schemas are built from. */
export const readLabels = (root = CONTENT_DIR): Labels =>
  check(`${root}/${SITE_NAME}`, siteRaw(root)["labels"], labelsSchema);

/** Checks one value against a schema, or throws a ContentError naming the file and each key. */
const check = <S extends z.ZodType>(file: string, data: unknown, schema: S): z.infer<S> => {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new ContentError(
      file,
      result.error.issues.map((i) => `${i.path.map(String).join(".") || "the file"}: ${i.message}`),
    );
  return result.data;
};

/**
 * Parses a file's YAML, or throws a ContentError naming it.
 *
 * @param astro Read it as Astro's loader does, where an unquoted time is a date.
 */
const yamlOf = (file: string, astro = false): unknown => {
  try {
    return parse(readFileSync(file, "utf8"), astro ? { customTags: ["timestamp"] } : {});
  } catch (error) {
    // The YAML parser throws only Errors.
    throw new ContentError(file, [(error as Error).message]);
  }
};

/** Each page folder of a kind that holds `page.yaml`, by name, in name order; `_` ones are templates. */
export const pageFolders = (root: string, dir: string): string[] => {
  const at = join(root, dir);
  return existsSync(at)
    ? readdirSync(at)
        .filter((f) => !f.startsWith("_") && existsSync(join(at, f, PAGE_NAME)))
        .toSorted()
    : [];
};

/** The kind each page folder holds, by its folder. */
const KIND_OF_DIR: Readonly<Record<string, string>> = {
  [PAGE_DIRS.albums]: "album",
  [PAGE_DIRS.projects]: "project",
  [PAGE_DIRS.recipes]: "recipe",
  [PAGE_DIRS.posts]: "post",
};

/** Every page document of a kind, checked, by its folder's name, as its content collection holds them. */
export const readPageDocs = <T>(root: string, dir: string, schema: z.ZodType): Entry<T>[] =>
  readFolders(root, dir, [KIND_OF_DIR[dir] ?? dir], readSiteFile(root)).map((folder) => ({
    id: folder.id,
    data: check(folder.file, pageDocOf(folder), schema) as T,
  }));

/** The hosted posts' folders: every `blog/posts/<folder>/` with a page.yaml but the `_` templates. */
export const hostedFolders = (root = CONTENT_DIR): string[] => pageFolders(root, PAGE_DIRS.posts);

/** Every hosted post's page document, checked, and its words (`body.md`), by folder. */
export const readHosted = (
  root = CONTENT_DIR,
  schema: z.ZodType = schemasFor(readLabels(root)).hosted,
): (Entry<HostedPage> & { body: string })[] =>
  readPageDocs<HostedPage>(root, PAGE_DIRS.posts, schema).map(({ id, data }) => {
    const body = join(root, PAGE_DIRS.posts, id, BODY_NAME);
    return { id, data, body: existsSync(body) ? readFileSync(body, "utf8") : "" };
  });

export { POSTS_DIR };

/** Every Lab project, from its page document: its facts, its slug (its folder's name) and words. */
export const readProjects = (
  root = CONTENT_DIR,
  schemas = schemasFor(readLabels(root)),
): (Entry<ProjectPage> & { body: string })[] =>
  readPageDocs<ProjectPage>(root, PAGE_DIRS.projects, schemas.projects).map(({ id, data }) => ({
    id,
    data,
    body: data.intro ?? "",
  }));

/** Studio's albums, from their page documents, each in its place in the list. */
export const readAlbums = (root = CONTENT_DIR, schemas = schemasFor(readLabels(root))) =>
  albumRecords(readPageDocs<AlbumPage>(root, PAGE_DIRS.albums, schemas.studio));

/** Every item's media record, checked, by its page path (`studio/albums/antarctica`). */
export const readRecords = (root = CONTENT_DIR): Entry<MediaRecord>[] =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => f.split(sep).join("/").endsWith(`/${RECORD_NAME}`))
    .map((f) => f.split(sep).join("/"))
    .toSorted()
    .map((f) => ({
      id: pathOfFolder(f.slice(0, -RECORD_NAME.length - 1)),
      data: check(`${root}/${f}`, yamlOf(join(root, f), true), recordSchema),
    }));

/**
 * Reads and checks every collection.
 *
 * @param root The content folder.
 * @returns Every collection, each record checked against its schema.
 */
export const readCollections = (root = CONTENT_DIR): Collections => {
  const schemas = schemasFor(readLabels(root));
  const site = readSiteFile(root);
  const records = (name: RecordCollection): Entry<unknown>[] => {
    const { dir, kinds, only } = RECORD_FOLDERS[name as FolderCollection];
    return readFolders(root, dir, kinds, site)
      .filter(only)
      .map((folder) => ({
        id: folder.id,
        data: check(folder.file, RECORD_OF[name as FolderCollection](folder), schemas[name]),
      }));
  };
  const documents = Object.fromEntries(
    DOCUMENTS.map((name) => [
      name,
      name === "labels"
        ? readLabels(root)
        : check(`${root}/${name}.yaml`, yamlOf(join(root, `${name}.yaml`)), DOCUMENT_SCHEMAS[name]),
    ]),
  );
  const albums = readPageDocs<AlbumPage>(root, PAGE_DIRS.albums, schemas.studio);
  const projects = readProjects(root, schemas);
  const hosted = readHosted(root, schemas.hosted);
  const collections = Object.fromEntries(
    RECORDS.map((name) => [
      name,
      name === "projects"
        ? projects.map(({ id, data }) => ({ id, data: projectRecord(id, data) }))
        : name === "studio"
          ? albumRecords(albums)
          : records(name),
    ]),
  );
  collections["posts"] = mergePosts(
    collections["posts"] as Entry<ExternalPost>[],
    hosted.map(({ id, data }) => ({ id, data: hostedPost(data) })),
  );
  return {
    ...(collections as unknown as Pick<Collections, RecordCollection>),
    ...(documents as Pick<Collections, DocumentCollection>),
    media: readRecords(root),
    pages: [
      ...pagesOf(PAGE_DIRS.albums, albums),
      ...pagesOf(PAGE_DIRS.projects, projects),
      ...pagesOf(PAGE_DIRS.posts, hosted),
    ],
  };
};

/** Where each language's page files live. */
export const PAGES_DIR = "pages";

/** A page file split into its front matter and its Markdown body; Windows line endings load too. */
export const splitPage = (file: string, text: string): { data: unknown; body: string } => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n)?([\s\S]*)$/.exec(text);
  if (!m) throw new ContentError(file, ["the file: no front matter between --- lines"]);
  try {
    // Both groups always match, if only the empty string.
    return { data: parse(m[1] as string), body: m[2] as string };
  } catch (error) {
    // The YAML parser throws only Errors.
    throw new ContentError(file, [(error as Error).message]);
  }
};

/**
 * Reads and checks every page file, for code that runs outside Astro.
 *
 * @param root The content folder.
 * @returns One entry per page, with its id (`en/about`), front matter and body.
 */
export const readPages = (root = CONTENT_DIR): { id: string; data: PageCopy; body: string }[] =>
  readdirSync(join(root, PAGES_DIR), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".md"))
    .toSorted()
    .map((f) => {
      const file = `${root}/${PAGES_DIR}/${f}`;
      const { data, body } = splitPage(file, readFileSync(join(root, PAGES_DIR, f), "utf8"));
      return { id: f.replace(/\.md$/, ""), data: check(file, data, pageSchema), body };
    });

/** Every collection read and put together, as the site sees it. */
export const readContent = (root = CONTENT_DIR): Content => assemble(readCollections(root));
