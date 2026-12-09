// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reads `content/` the way the content collections do, for code that runs outside Astro: the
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
  type HostedPost,
  type Post,
  type PageCopy,
  accessibilitySchema,
  DOCUMENTS,
  labelsSchema,
  mediaSchema,
  RECORDS,
  schemasFor,
  usesSchema,
  type DocumentCollection,
  type Labels,
  type RecordCollection,
} from "./schema.ts";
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
export const CONTENT_DIR = "content";

/** The record collections that keep one list in one file; the rest have a folder of files. */
export const LISTS: ReadonlySet<RecordCollection> = new Set(["posts"]);

/** A post's id: its slug, or its title made into one when it is external. */
const postId = (p: Record<string, unknown>): string =>
  String(p["slug"] ?? p["title"])
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * The parser for a list file, such as `posts.yaml`: each record by id, with its place in the list
 * as its `order`.
 */
export const listEntries = (text: string): Record<string, Record<string, unknown>> =>
  Object.fromEntries(
    (parse(text) as Record<string, unknown>[]).map((p, i) => [postId(p), { ...p, order: i + 1 }]),
  );

/** The parser for a single-document file, such as `uses.yaml`: one entry, named after the file. */
export const documentEntry =
  (name: DocumentCollection) =>
  (text: string): Record<string, Record<string, unknown>> => ({
    [name]: parse(text) as Record<string, unknown>,
  });

/** The schema of each single-document collection. */
export const DOCUMENT_SCHEMAS = {
  labels: labelsSchema,
  uses: usesSchema,
  accessibility: accessibilitySchema,
  media: mediaSchema,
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

/** Parses a file's YAML, or throws a ContentError naming it. */
const yamlOf = (file: string): unknown => {
  try {
    return parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new ContentError(file, [error instanceof Error ? error.message : String(error)]);
  }
};

/** The hosted posts' folders: every `content/posts/<folder>/index.mdx` but the `_` templates. */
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

/**
 * Reads and checks every collection.
 *
 * @param root The content folder.
 * @returns Every collection, each record checked against its schema.
 */
export const readCollections = (root = CONTENT_DIR): Collections => {
  const schemas = schemasFor(readLabels(root));
  const records = (name: RecordCollection): Entry<unknown>[] => {
    if (LISTS.has(name)) {
      const file = `${root}/${name}.yaml`;
      return Object.entries(listEntries(readFileSync(file, "utf8"))).map(([id, data]) => ({
        id,
        data: check(`${file} (${id})`, data, schemas[name]),
      }));
    }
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
  const collections = Object.fromEntries(RECORDS.map((name) => [name, records(name)]));
  collections["posts"] = mergePosts(
    collections["posts"] as Entry<Post>[],
    readHosted(root, schemas.hosted),
  );
  return {
    ...(collections as unknown as Pick<Collections, RecordCollection>),
    ...(documents as Pick<Collections, DocumentCollection>),
  };
};

/** Every collection read and put together, as the site sees it. */
/** Where each language's page files live. */
export const PAGES_DIR = "pages";

/** A page file split into its front matter and its Markdown body. */
export const splitPage = (file: string, text: string): { data: unknown; body: string } => {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) throw new ContentError(file, ["the file: no front matter between --- lines"]);
  try {
    return { data: parse(m[1] ?? ""), body: m[2] ?? "" };
  } catch (error) {
    throw new ContentError(file, [error instanceof Error ? error.message : String(error)]);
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

export const readContent = (root = CONTENT_DIR): Content => assemble(readCollections(root));
