// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The content collections. Every page is a folder at its address under `src/content/` holding its
 * `page.yaml` (in the short form), and, where it has pictures or files, the `media.yaml` the media
 * app writes: entries (`professional/software/<slug>/`, `studio/albums/<slug>/`, …), Home, the
 * section and list pages and the plain pages alike. `site.yaml` holds the labels, the list pages'
 * filter groups and the recipe weights. The site's own pictures, such as the portrait, are Home's
 * media, in the `media.yaml` beside Home's `page.yaml`. A file that breaks
 * its schema fails the build with its name and key.
 *
 * @module
 */

/* v8 ignore file -- Astro's loader wiring, run by every build; the parsers it uses are tested through files.ts */

import { defineCollection } from "astro:content";
import type { Loader, LoaderContext } from "astro/loaders";
import { pathOfFolder, RECORD_NAME, recordSchema } from "@markurtz/media-contract/records";
import { glob } from "astro/loaders";
import { z } from "zod";
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { CONTENT_DIR, readLabels } from "./lib/content/files";
import {
  accessibilityOf,
  copyOf,
  keptProse,
  OWN_PAGES,
  ownLookups,
  readOwnPage,
  toolkitOf,
  type OwnLookups,
  type OwnPageName,
} from "./lib/content/static";
import { inFolder, oneAtATime, pageOfFolder, setIssues } from "./lib/content/dev-issues";
import { ContentError } from "./lib/content/load";
import { PAGE_DIRS } from "./lib/content/pages";
import {
  readFolders,
  readSiteFile,
  RECORD_FOLDERS,
  recordOf,
  type FolderCollection,
  type ReadFolder,
} from "./lib/content/short";
import { labelsSchema } from "./lib/content/schema";
import type { Site } from "@markurtz/content/site";

/**
 * A run's page problems on the dev server: each page that fails its check is logged and left out,
 * its last good version kept, and its problem held for the page it costs. None in a build, which
 * stops at the first.
 */
interface Failures {
  /** Takes one page's problem: its folder's name and the page that shows it. */
  readonly failed: (error: ContentError, id: string, page: string) => void;
  /** The folders' names that failed this run, whose last good version stays. */
  readonly ids: ReadonlySet<string>;
}

type Load = (context: LoaderContext, failures?: Failures) => Promise<void>;

/**
 * Loads a collection from page folders, and loads it again when a file of the content folder
 * changes, so the dev server follows every edit. On the dev server (the only one with a watcher)
 * a page that fails its check costs only that page, and a fixed file brings it back.
 */
const folders = (name: string, load: Load): Loader => ({
  name,
  load: async (context) => {
    const { watcher } = context;
    const run = async (): Promise<void> => {
      if (!watcher) return load(context);
      const found = new Map<string, ContentError>();
      const ids = new Set<string>();
      const failed = (error: ContentError, id: string, page: string): void => {
        context.logger.error(String(error));
        ids.add(id);
        found.set(page, error);
      };
      try {
        await load(context, { failed, ids });
      } catch (error) {
        // A file mid-edit can fail to read as a whole: say so, and keep what was loaded and the
        // problems already found, which this run did not get to check again.
        context.logger.error(String(error));
        return;
      }
      setIssues(name, found);
    };
    await run();
    // One read at a time, and one for a burst of changes, so an older read never lands last.
    const changed = oneAtATime(run);
    watcher?.on("all", (_event, path) => {
      if (inFolder(CONTENT_DIR, path)) changed();
    });
  },
});

/**
 * Puts a run's entries in a collection's store: the entries read, and, on the dev server, the last
 * good version of each page that failed this run.
 */
const replaceAll = (
  store: LoaderContext["store"],
  entries: readonly Parameters<LoaderContext["store"]["set"]>[0][],
  failures?: Failures,
): void => {
  const read = new Set(entries.map((e) => e.id));
  for (const id of store.keys()) if (!read.has(id) && !failures?.ids.has(id)) store.delete(id);
  for (const entry of entries) store.set(entry);
};

/** Hands a folder's problem on with the page it costs, while the dev server gave somewhere to. */
const folderFailed = (dir: string, own: boolean, failures?: Failures) =>
  (failures &&
    ((error: ContentError, id: string) =>
      failures.failed(error, id, pageOfFolder(`${dir}/${id}`, own)))) ||
  undefined;

/** The site's own pages, read; on the dev server, one that fails is handed on and left out. */
const ownPages = (site: Site, lookups: OwnLookups, failures?: Failures) =>
  (Object.keys(OWN_PAGES) as OwnPageName[]).flatMap((name) => {
    const page = () => {
      const read = readOwnPage(CONTENT_DIR, name, site);
      return [{ read, copy: copyOf(read, site, lookups) }];
    };
    if (!failures) return page();
    try {
      return page();
    } catch (error) {
      if (!(error instanceof ContentError)) throw error;
      failures.failed(error, `en/${name}`, pageOfFolder(OWN_PAGES[name].folder, true));
      return [];
    }
  });

/**
 * A record collection, one page folder per record: each its page's model, which its kind's schema
 * checked as it was read.
 */
const records = (name: FolderCollection) =>
  defineCollection({
    loader: folders(`${name}-pages`, async ({ store, parseData, generateDigest }, failures) => {
      const { dir, kinds, only } = RECORD_FOLDERS[name];
      const read = readFolders(
        CONTENT_DIR,
        dir,
        kinds,
        readSiteFile(CONTENT_DIR),
        undefined,
        folderFailed(dir, false, failures),
      ).filter(only);
      const entries = await Promise.all(
        read.map(async (folder: ReadFolder) => {
          const data = recordOf(folder);
          return {
            id: folder.id,
            data: await parseData({ id: folder.id, data, filePath: folder.file }),
            filePath: folder.file,
            digest: generateDigest(data),
          };
        }),
      );
      replaceAll(store, entries, failures);
    }),
  });

/**
 * A kind's page documents, `<dir>/<folder>/page.yaml`, by folder; `_` folders are templates. A page's
 * `intro` is Markdown: it is the entry's body, rendered by the site's processor, so `render()` shows it.
 */
const pages = (dir: string, kind: string) =>
  defineCollection({
    loader: folders(
      `${kind}-pages`,
      async ({ store, parseData, renderMarkdown, generateDigest }, failures) => {
        const read = readFolders(
          CONTENT_DIR,
          dir,
          [kind],
          readSiteFile(CONTENT_DIR),
          undefined,
          folderFailed(dir, true, failures),
        );
        const entries = await Promise.all(
          read.map(async (folder) => {
            const doc = folder.page;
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
              entry.rendered = await keptProse(store.get(folder.id), entry.digest as string, () =>
                renderMarkdown(intro, { fileURL }),
              );
            }
            return entry;
          }),
        );
        replaceAll(store, entries, failures);
      },
    ),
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
          // A file can go between the listing and this look at it (an editor's swap file).
          const changed = statSync(at, { throwIfNoEntry: false })?.mtimeMs;
          if (changed === undefined) continue;
          list.push(`${entry.name}@${changed}`);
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
  projects: pages(PAGE_DIRS.projects, "project"),
  /** Studio's albums' page documents, by slug. */
  studio: pages(PAGE_DIRS.albums, "album"),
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
  }),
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
  hosted: pages(PAGE_DIRS.posts, "post"),
  /**
   * The site's own pages' words, by `<lang>/<page>`: Home, the section and list pages and the plain
   * pages, each from its page.yaml, with its prose rendered by the site's processor.
   */
  pages: defineCollection({
    loader: folders(
      "own-pages",
      async ({ store, parseData, renderMarkdown, generateDigest }, failures) => {
        const site = readSiteFile(CONTENT_DIR);
        const lookups = ownLookups(CONTENT_DIR, site);
        const entries = await Promise.all(
          ownPages(site, lookups, failures).map(async ({ read, copy: { data: copy, body } }) => {
            const id = `en/${read.name}`;
            const entry: Parameters<typeof store.set>[0] = {
              id,
              data: await parseData({ id, data: copy, filePath: read.file }),
              filePath: read.file,
              digest: generateDigest({ copy, body }),
            };
            if (body) {
              entry.body = body;
              entry.rendered = await keptProse(store.get(id), entry.digest as string, () =>
                renderMarkdown(body, { fileURL: pathToFileURL(resolve(read.file)) }),
              );
            }
            return entry;
          }),
        );
        replaceAll(store, entries, failures);
      },
    ),
  }),
};
