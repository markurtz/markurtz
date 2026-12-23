// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The content collections. Every page is a folder at its address under `src/content/` holding its
 * `page.yaml` (in the short form), and, where it has pictures or files, the `media.yaml` the media
 * app writes: entries (`professional/software/<slug>/`, `studio/albums/<slug>/`, …), Home, the
 * section and list pages and the plain pages alike. `site.yaml` holds the labels, the list pages'
 * filter groups and the recipe weights; the site's own photos are one document. A file that breaks
 * its schema fails the build with its name and key.
 *
 * @module
 */

/* v8 ignore file -- Astro's loader wiring, run by every build; the parsers it uses are tested through files.ts */

import { defineCollection } from "astro:content";
import type { Loader, LoaderContext } from "astro/loaders";
import { z } from "zod";
import { pathOfFolder, RECORD_NAME, recordSchema } from "@markurtz/media-contract/records";
import { file, glob } from "astro/loaders";
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { CONTENT_DIR, documentEntry, DOCUMENT_SCHEMAS, readLabels } from "./lib/content/files";
import {
  accessibilityOf,
  copyOf,
  ownLookups,
  readOwnPage,
  readOwnPages,
  toolkitOf,
} from "./lib/content/static";
import { PAGE_DIRS } from "./lib/content/pages";
import {
  pageDocOf,
  readFolders,
  readSiteFile,
  RECORD_FOLDERS,
  RECORD_OF,
  type FolderCollection,
  type ReadFolder,
} from "./lib/content/short";
import { labelsSchema, pageSchema, schemasFor } from "./lib/content/schema";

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
const document = (name: "photos") =>
  defineCollection({
    loader: file(`${CONTENT_DIR}/${name}.yaml`, { parser: documentEntry(name) }),
    schema: DOCUMENT_SCHEMAS[name],
  });

/**
 * Every page folder's files, each with when it last changed, by folder. No page reads it: the site
 * reads some files outside a collection (recipes and their Cooklang, experiments), and a file or
 * folder made, changed, moved or taken away changes this, which has the dev site read them again.
 */
const contentFiles = defineCollection({
  loader: folders("content-files", async ({ store, generateDigest }) => {
    const found = new Map<string, string[]>();
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const at = join(dir, entry.name);
        if (entry.isDirectory()) walk(at);
        else if (!entry.name.endsWith(".writing")) {
          const folder = relative(CONTENT_DIR, dir).split("\\").join("/");
          const list = found.get(folder) ?? [];
          list.push(`${entry.name}@${statSync(at).mtimeMs}`);
          found.set(folder, list);
        }
      }
    };
    walk(CONTENT_DIR);
    store.clear();
    for (const [id, files] of found) {
      const data = { files: files.toSorted() };
      store.set({ id: id || "home", data, digest: generateDigest(data) });
    }
  }),
  schema: z.object({ files: z.array(z.string()) }),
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
  /** Toolkit's gear, from its page's gear rows. */
  toolkit: defineCollection({
    loader: folders("toolkit-page", async ({ store, parseData }) => {
      const read = readOwnPage(CONTENT_DIR, "toolkit", readSiteFile(CONTENT_DIR));
      const data = await parseData({ id: "toolkit", data: toolkitOf(read), filePath: read.file });
      store.clear();
      store.set({ id: "toolkit", data, filePath: read.file });
    }),
    schema: DOCUMENT_SCHEMAS.toolkit,
  }),
  /** The accessibility statement, from its page's facts. */
  accessibility: defineCollection({
    loader: folders("accessibility-page", async ({ store, parseData }) => {
      const read = readOwnPage(CONTENT_DIR, "accessibility", readSiteFile(CONTENT_DIR));
      const data = await parseData({
        id: "accessibility",
        data: accessibilityOf(read),
        filePath: read.file,
      });
      store.clear();
      store.set({ id: "accessibility", data, filePath: read.file });
    }),
    schema: DOCUMENT_SCHEMAS.accessibility,
  }),
  photos: document("photos"),
  files: contentFiles,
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
  /**
   * The site's own pages' words, by `<lang>/<page>`: Home, the section and list pages and the plain
   * pages, each from its page.yaml, with its prose rendered by the site's processor.
   */
  pages: defineCollection({
    loader: folders("own-pages", async ({ store, parseData, renderMarkdown, generateDigest }) => {
      const site = readSiteFile(CONTENT_DIR);
      const lookups = ownLookups(CONTENT_DIR, site);
      const entries = await Promise.all(
        readOwnPages(CONTENT_DIR, site).map(async (read) => {
          const { data: copy, body } = copyOf(read, site, lookups);
          const id = `en/${read.name}`;
          const entry: Parameters<typeof store.set>[0] = {
            id,
            data: await parseData({ id, data: copy, filePath: read.file }),
            filePath: read.file,
            digest: generateDigest({ copy, body }),
          };
          if (body) {
            entry.body = body;
            entry.rendered = await renderMarkdown(body, {
              fileURL: pathToFileURL(resolve(read.file)),
            });
          }
          return entry;
        }),
      );
      store.clear();
      for (const entry of entries) store.set(entry);
    }),
    schema: pageSchema,
  }),
};
