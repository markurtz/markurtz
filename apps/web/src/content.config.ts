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
import type { Loader, LoaderContext } from "astro/loaders";
import { z } from "zod";
import { pathOfFolder, RECORD_NAME, recordSchema } from "@markurtz/media-contract/records";
import { file, glob } from "astro/loaders";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  CONTENT_DIR,
  documentEntry,
  DOCUMENT_SCHEMAS,
  PAGES_DIR,
  readLabels,
} from "./lib/content/files";
import { BODY_NAME, PAGE_DIRS } from "./lib/content/pages";
import {
  pageDocOf,
  readFolders,
  readSiteFile,
  RECORD_FOLDERS,
  RECORD_OF,
  type FolderCollection,
  type ReadFolder,
} from "./lib/content/short";
import {
  labelsSchema,
  pageSchema,
  schemasFor,
  type DocumentCollection,
} from "./lib/content/schema";

const schemas = schemasFor(readLabels());

/**
 * Loads a collection from page folders, and loads it again when a file of the content folder
 * changes, so the dev site follows every edit.
 */
const folders = (name: string, load: (context: LoaderContext) => Promise<void>): Loader => ({
  name,
  load: async (context) => {
    await load(context);
    context.watcher?.on("all", (_event, path) => {
      if (!resolve(path).startsWith(resolve(CONTENT_DIR))) return;
      // A file mid-edit can fail to read: say so and keep the dev server running.
      load(context).catch((error: unknown) => context.logger.error(String(error)));
    });
  },
});

/** A record collection, one page folder per record, in the shape its records have. */
const records = (name: FolderCollection) =>
  defineCollection({
    loader: folders(`${name}-pages`, async ({ store, parseData, generateDigest }) => {
      const { dir, kinds, only } = RECORD_FOLDERS[name];
      const read = readFolders(CONTENT_DIR, dir, kinds, readSiteFile(CONTENT_DIR)).filter(only);
      const entries = await Promise.all(
        read.map(async (folder: ReadFolder) => {
          const data = RECORD_OF[name](folder);
          return {
            id: folder.id,
            data: await parseData({ id: folder.id, data, filePath: folder.file }),
            filePath: folder.file,
            digest: generateDigest(data),
          };
        }),
      );
      store.clear();
      for (const entry of entries) store.set(entry);
    }),
    schema: schemas[name],
  });

/**
 * A kind's page documents, `<dir>/<folder>/page.yaml`, by folder; `_` folders are templates. A page's
 * `intro` is Markdown: it is the entry's body, rendered by the site's processor, so `render()` shows it.
 */
const pages = (dir: string, kind: string, schema: z.ZodType) =>
  defineCollection({
    loader: folders(
      `${kind}-pages`,
      async ({ store, parseData, renderMarkdown, generateDigest }) => {
        const read = readFolders(CONTENT_DIR, dir, [kind], readSiteFile(CONTENT_DIR));
        const entries = await Promise.all(
          read.map(async (folder) => {
            const doc = pageDocOf(folder);
            const data = await parseData({ id: folder.id, data: doc, filePath: folder.file });
            const intro = typeof data.intro === "string" ? data.intro : undefined;
            const fileURL = pathToFileURL(resolve(folder.file));
            const entry: Parameters<typeof store.set>[0] = {
              id: folder.id,
              data,
              filePath: folder.file,
              digest: generateDigest(doc),
            };
            if (intro) {
              entry.body = intro;
              entry.rendered = await renderMarkdown(intro, { fileURL });
            }
            return entry;
          }),
        );
        store.clear();
        for (const entry of entries) store.set(entry);
      },
    ),
    schema,
  });

/** A collection holding one document, named after its file. */
const document = (name: Exclude<DocumentCollection, "labels">) =>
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
  projects: pages(PAGE_DIRS.projects, "project", schemas.projects),
  /** Studio's albums' page documents, by slug. */
  studio: pages(PAGE_DIRS.albums, "album", schemas.studio),
  posts: records("posts"),
  /** The labels, from site.yaml. */
  labels: defineCollection({
    loader: folders("site-labels", async ({ store, parseData }) => {
      const data = await parseData({ id: "labels", data: readLabels() });
      store.clear();
      store.set({ id: "labels", data });
    }),
    schema: labelsSchema,
  }),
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
  hosted: pages(PAGE_DIRS.posts, "post", schemas.hosted),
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
