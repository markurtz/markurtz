// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The content collections. Records are one YAML file each in `src/content/<collection>/`, except the
 * posts, which stay one list, and Lab's projects, one `.build` file each (YAML facts, then Cooklang
 * steps); the labels, kit, accessibility statement and media list are single
 * documents; each page's words are a Markdown file in `src/content/pages/<lang>/`. A file that breaks
 * its schema fails the build with its name and key.
 *
 * @module
 */

/* v8 ignore file -- Astro's loader wiring, run by every build; the parsers it uses are tested through files.ts */

import { defineCollection } from "astro:content";
import { file, glob, type Loader } from "astro/loaders";
import { join } from "node:path";

import {
  CONTENT_DIR,
  documentEntry,
  DOCUMENT_SCHEMAS,
  PAGES_DIR,
  POSTS_DIR,
  readLabels,
} from "./lib/content/files";
import { PROJECTS_DIR, readProjects } from "./lib/content/projects";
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

/**
 * Lab's projects: every `.build` file, read and checked by projects.ts (facts, steps and that each
 * download is in public/), and read again when one changes under the dev server.
 */
const projectFiles: Loader = {
  name: "build-files",
  load: async ({ store, watcher }) => {
    const sync = (): void => {
      store.clear();
      for (const { id, data } of readProjects(CONTENT_DIR, readLabels()))
        store.set({ id, data: data as unknown as Record<string, unknown> });
    };
    sync();
    const dir = join(CONTENT_DIR, PROJECTS_DIR);
    watcher?.add(dir);
    watcher?.on("all", (_event, path) => {
      if (path.includes(dir) && path.endsWith(".build")) sync();
    });
  },
};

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
  projects: defineCollection({ loader: projectFiles }),
  studio: records("studio"),
  posts: records("posts"),
  labels: document("labels"),
  toolkit: document("toolkit"),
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
