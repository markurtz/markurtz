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
import { join } from "node:path";
import { parse } from "yaml";
import type { z } from "zod";

import {
  pageSchema,
  type ExternalPost,
  type HostedPost,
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
  type ProjectRecord,
  type RecordCollection,
} from "./schema.ts";
import { recordSchema } from "@markurtz/media-contract/records";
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

/** The labels file, which the record schemas are built from. */
export const readLabels = (root = CONTENT_DIR): Labels =>
  check(
    `${root}/labels.yaml`,
    parse(readFileSync(join(root, "labels.yaml"), "utf8")),
    labelsSchema,
  );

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

/** The hosted posts' folders: every `src/content/posts/<folder>/index.mdx` but the `_` templates. */
export const hostedFolders = (root = CONTENT_DIR): string[] => {
  const dir = join(root, POSTS_DIR);
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => !f.startsWith("_") && existsSync(join(dir, f, "index.mdx")))
        .toSorted()
    : [];
};

/** Every hosted post's front matter, checked, and its body, by folder. */
export const readHosted = (
  root = CONTENT_DIR,
  schema: z.ZodType = schemasFor(readLabels(root)).hosted,
): (Entry<HostedPost> & { body: string })[] =>
  hostedFolders(root).map((folder) => {
    const file = `${root}/${POSTS_DIR}/${folder}/index.mdx`;
    const { data, body } = splitPage(
      file,
      readFileSync(join(root, POSTS_DIR, folder, "index.mdx"), "utf8"),
    );
    return { id: folder, data: check(file, data, schema) as HostedPost, body };
  });

export { POSTS_DIR };

/** Where Lab's projects live: one Markdown file each, `<slug>.md`. */
export const PROJECTS_DIR = "projects";

/**
 * Every Lab project's file: its front matter checked, its slug from its name, and its body, both
 * on the entry (as Astro gives it) and in the record (for the parts' words).
 */
export const readProjects = (
  root = CONTENT_DIR,
  schemas = schemasFor(readLabels(root)),
): (Entry<ProjectRecord> & { body: string })[] =>
  readdirSync(join(root, PROJECTS_DIR))
    .filter((f) => f.endsWith(".md"))
    .toSorted()
    .map((f) => {
      const file = `${root}/${PROJECTS_DIR}/${f}`;
      const slug = f.replace(/\.md$/, "");
      const { data, body } = splitPage(file, readFileSync(join(root, PROJECTS_DIR, f), "utf8"));
      return { id: slug, data: { ...check(file, data, schemas.projects), slug, body }, body };
    });

/** Where the items' media records live, inside the content folder: one per item, by page path. */
export const MEDIA_DIR = "media";

/** Every item's media record, checked, by its page path (`studio/albums/antarctica`). */
export const readRecords = (root = CONTENT_DIR): Entry<MediaRecord>[] => {
  const dir = join(root, MEDIA_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".yaml"))
    .toSorted()
    .map((f) => ({
      id: f.replace(/\.yaml$/, ""),
      data: check(`${root}/${MEDIA_DIR}/${f}`, yamlOf(join(dir, f), true), recordSchema),
    }));
};

/**
 * Reads and checks every collection.
 *
 * @param root The content folder.
 * @returns Every collection, each record checked against its schema.
 */
export const readCollections = (root = CONTENT_DIR): Collections => {
  const schemas = schemasFor(readLabels(root));
  const records = (name: RecordCollection): Entry<unknown>[] => {
    return readdirSync(join(root, name))
      .filter((f) => f.endsWith(".yaml"))
      .toSorted()
      .map((f) => ({
        id: f.replace(/\.yaml$/, ""),
        data: check(`${root}/${name}/${f}`, yamlOf(join(root, name, f)), schemas[name]),
      }));
  };
  const documents = Object.fromEntries(
    DOCUMENTS.map((name) => [
      name,
      check(`${root}/${name}.yaml`, yamlOf(join(root, `${name}.yaml`)), DOCUMENT_SCHEMAS[name]),
    ]),
  );
  const collections = Object.fromEntries(
    RECORDS.map((name) => [
      name,
      name === "projects" ? readProjects(root, schemas) : records(name),
    ]),
  );
  collections["posts"] = mergePosts(
    collections["posts"] as Entry<ExternalPost>[],
    readHosted(root, schemas.hosted),
  );
  return {
    ...(collections as unknown as Pick<Collections, RecordCollection>),
    ...(documents as Pick<Collections, DocumentCollection>),
    media: readRecords(root),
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
