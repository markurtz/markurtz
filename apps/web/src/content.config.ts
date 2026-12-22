// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The content collections. Albums, Lab's projects and hosted posts each have a folder named by
 * their page path (`studio/albums/<slug>/`, `lab/projects/<slug>/`, `blog/posts/<yyyy-mm>-<slug>/`)
 * holding their page document (`page.yaml`), their media record (`media.yaml`) and, for a hosted
 * post, its words (`body.md`). Other records are one YAML file each in `src/content/<collection>/`,
 * except the posts published elsewhere, one file each in `src/content/posts/`; the labels, kit,
 * accessibility statement and the site's own photos are single documents; each page's words are a
 * Markdown file in `src/content/pages/<lang>/`. A file that breaks its schema fails the build with
 * its name and key.
 *
 * @module
 */

/* v8 ignore file -- Astro's loader wiring, run by every build; the parsers it uses are tested through files.ts */

import { defineCollection } from "astro:content";
import { z } from "zod";
import {
  PAGE_NAME,
  pathOfFolder,
  RECORD_NAME,
  recordSchema,
} from "@markurtz/media-contract/records";
import { file, glob } from "astro/loaders";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";

import {
  CONTENT_DIR,
  documentEntry,
  DOCUMENT_SCHEMAS,
  PAGES_DIR,
  pageFolders,
  readLabels,
} from "./lib/content/files";
import { BODY_NAME, PAGE_DIRS } from "./lib/content/pages";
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
 * A kind's page documents, `<dir>/<folder>/page.yaml`, by folder; `_` folders are templates. A page's
 * `intro` is Markdown: it is the entry's body, rendered by the site's processor, so `render()` shows it.
 */
const pages = (dir: string, schema: z.ZodType) =>
  defineCollection({
    loader: {
      name: "page-documents",
      load: async ({ store, parseData, renderMarkdown, generateDigest }) => {
        store.clear();
        const entries = await Promise.all(
          pageFolders(CONTENT_DIR, dir).map(async (folder) => {
            const filePath = join(CONTENT_DIR, dir, folder, PAGE_NAME);
            const raw = readFileSync(filePath, "utf8");
            const data = await parseData({ id: folder, data: parse(raw) ?? {}, filePath });
            const intro = typeof data.intro === "string" ? data.intro : undefined;
            const fileURL = pathToFileURL(resolve(filePath));
            const entry: Parameters<typeof store.set>[0] = {
              id: folder,
              data,
              filePath,
              digest: generateDigest(raw),
            };
            if (intro) {
              entry.body = intro;
              entry.rendered = await renderMarkdown(intro, { fileURL });
            }
            return entry;
          }),
        );
        for (const entry of entries) store.set(entry);
      },
    },
    schema,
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
  /** Lab's projects' page documents, by slug. */
  projects: pages(PAGE_DIRS.projects, schemas.projects),
  /** Studio's albums' page documents, by slug. */
  studio: pages(PAGE_DIRS.albums, schemas.studio),
  posts: records("posts"),
  labels: document("labels"),
  toolkit: document("toolkit"),
  accessibility: document("accessibility"),
  photos: document("photos"),
  /** Each item's media record, `<page folder>/media.yaml`, by its page path (`studio/albums/antarctica`). */
  media: defineCollection({
    loader: glob({
      pattern: `**/${RECORD_NAME}`,
      base: `./${CONTENT_DIR}`,
      generateId: ({ entry }) => pathOfFolder(entry.slice(0, -RECORD_NAME.length - 1)),
    }),
    schema: recordSchema,
  }),
  /** Hosted posts' page documents, by folder. */
  hosted: pages(PAGE_DIRS.posts, schemas.hosted),
  /** Hosted posts' words (`body.md`, Markdown with no front matter), by folder. */
  bodies: defineCollection({
    loader: glob({
      pattern: `[!_]*/${BODY_NAME}`,
      base: `./${CONTENT_DIR}/${PAGE_DIRS.posts}`,
      generateId: ({ entry }) => entry.split("/")[0] ?? entry,
    }),
    schema: z.strictObject({}),
  }),
  /** Each page's words, one Markdown file per page in a folder per language. */
  pages: defineCollection({
    loader: glob({ pattern: "**/*.md", base: `./${CONTENT_DIR}/${PAGES_DIR}` }),
    schema: pageSchema,
  }),
};
