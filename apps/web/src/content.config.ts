// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The content collections. Records are one YAML file each in `src/content/<collection>/`, except the
 * posts, which stay one list, and Lab's projects, one Markdown file each (front matter, then its
 * words); the labels, kit, accessibility statement and the site's own photos are single
 * documents; each item's media record is one YAML file under `src/content/media/`, named by its
 * page path; each page's words are a Markdown file in `src/content/pages/<lang>/`. A file that breaks
 * its schema fails the build with its name and key.
 *
 * @module
 */

/* v8 ignore file -- Astro's loader wiring, run by every build; the parsers it uses are tested through files.ts */

import { defineCollection } from "astro:content";
import { RECORDS_DIR, recordSchema } from "@markurtz/media-contract/records";
import { file, glob } from "astro/loaders";

import {
  CONTENT_DIR,
  documentEntry,
  DOCUMENT_SCHEMAS,
  PAGES_DIR,
  POSTS_DIR,
  PROJECTS_DIR,
  readLabels,
} from "./lib/content/files";
import {
  pageSchema,
  schemasFor,
  type DocumentCollection,
  type RecordCollection,
} from "./lib/content/schema";

const schemas = schemasFor(readLabels());

/** A collection of one YAML file per record. */
const records = (name: RecordCollection) =>
  defineCollection({
    loader: glob({ pattern: "*.yaml", base: `./${CONTENT_DIR}/${name}` }),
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
  /** Lab's projects, one Markdown file each: its facts as front matter, its words as the body. */
  projects: defineCollection({
    loader: glob({ pattern: "*.md", base: `./${CONTENT_DIR}/${PROJECTS_DIR}` }),
    schema: schemas.projects,
  }),
  studio: records("studio"),
  posts: records("posts"),
  labels: document("labels"),
  toolkit: document("toolkit"),
  accessibility: document("accessibility"),
  photos: document("photos"),
  /** Each item's media record, by its page path (`studio/albums/antarctica`). */
  media: defineCollection({
    loader: glob({
      pattern: "**/*.yaml",
      base: `./${RECORDS_DIR}`,
      generateId: ({ entry }) => entry.replace(/\.yaml$/, ""),
    }),
    schema: recordSchema,
  }),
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
