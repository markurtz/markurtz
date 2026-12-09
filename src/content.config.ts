// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The content collections. Records are one YAML file each in `content/<collection>/`, except the
 * posts, which stay one list; the labels, kit, accessibility statement and media list are single
 * documents; each page's words are a Markdown file in `content/pages/<lang>/`. A file that breaks its schema fails the build with its name and key.
 *
 * @module
 */

import { defineCollection } from "astro:content";
import { file, glob } from "astro/loaders";

import {
  CONTENT_DIR,
  documentEntry,
  DOCUMENT_SCHEMAS,
  LISTS,
  listEntries,
  PAGES_DIR,
  POSTS_DIR,
  readLabels,
} from "./lib/content/files";
import {
  pageSchema,
  schemasFor,
  type DocumentCollection,
  type RecordCollection,
} from "./lib/content/schema";

const schemas = schemasFor(readLabels());

/** A collection of one YAML file per record, or of one list file. */
const records = (name: RecordCollection) =>
  defineCollection({
    loader: LISTS.has(name)
      ? file(`${CONTENT_DIR}/${name}.yaml`, { parser: listEntries })
      : glob({ pattern: "*.yaml", base: `./${CONTENT_DIR}/${name}` }),
    schema: schemas[name],
  });

/** A collection holding one document, named after its file. */
const document = (name: DocumentCollection) =>
  defineCollection({
    loader: file(`${CONTENT_DIR}/${name}.yaml`, { parser: documentEntry(name) }),
    schema: DOCUMENT_SCHEMAS[name],
  });

export const collections = {
  roles: records("roles"),
  education: records("education"),
  software: records("software"),
  research: records("research"),
  talks: records("talks"),
  workshop: records("workshop"),
  studio: records("studio"),
  posts: records("posts"),
  labels: document("labels"),
  uses: document("uses"),
  accessibility: document("accessibility"),
  media: document("media"),
  /** Hosted posts, one MDX file in a folder each; a folder starting with `_` is a template. */
  hosted: defineCollection({
    loader: glob({
      pattern: "[!_]*/index.mdx",
      base: `./${CONTENT_DIR}/${POSTS_DIR}`,
      generateId: ({ entry }) => entry.split("/")[0] ?? entry,
    }),
    schema: schemas.hosted,
  }),
  /** Each page's words, one Markdown file per page in a folder per language. */
  pages: defineCollection({
    loader: glob({ pattern: "**/*.md", base: `./${CONTENT_DIR}/${PAGES_DIR}` }),
    schema: pageSchema,
  }),
};
