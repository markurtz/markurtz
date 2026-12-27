// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// astro:content for the unit tests, which run outside Astro's content layer: the same collections as
// src/content.config.ts defines, read from src/content/ through the same functions its loaders call,
// and page prose rendered with the same Markdown processor and plugins (src/lib/markdown.ts).
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { createComponent, render as html, unescapeHTML } from "astro/runtime/server/index.js";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { dirOf } from "@markurtz/content/kinds";
import {
  pathOfFolder,
  RECORD_NAME,
  recordSchema,
  type MediaRecord,
} from "@markurtz/media-contract/records";
import { readLabels } from "../../src/lib/content/files";
import { PLAIN, type Entry, type PlainCollection } from "../../src/lib/content/load";
import { readFolders, readSiteFile, RECORD_FOLDERS, recordOf } from "../../src/lib/content/short";
import {
  accessibilityOf,
  copyOf,
  OWN_PAGES,
  ownLookups,
  readOwnPage,
  toolkitOf,
  type OwnPageName,
} from "../../src/lib/content/static";
import { MARKDOWN } from "../../src/lib/markdown";

/** The site's content, wherever the tests run from (the repo's README tests run from the root). */
const CONTENT = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/content");

/** The sample media records the tests read with the real ones (tests/fixtures/<page path>/media.yaml). */
const SAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");

/** Every media record under a folder, by its page path, its times read as Astro reads them. */
export const mediaRecords = (root: string): Entry<MediaRecord>[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.name === RECORD_NAME)
    .map((f) => join(f.parentPath, f.name))
    .toSorted()
    .map((file) => ({
      id: pathOfFolder(relative(root, dirname(file))),
      data: recordSchema.parse(
        parse(readFileSync(file, "utf8"), { customTags: ["timestamp"] }),
      ) as MediaRecord,
    }));

/** A kind's page documents, by folder, each with its intro as its body. */
const documents = (kind: string) =>
  readFolders(CONTENT, dirOf(kind), [kind], readSiteFile(CONTENT)).map(({ id, page }) => ({
    id,
    data: page,
    body: typeof page["intro"] === "string" ? page["intro"] : "",
  }));

/** One of the site's own pages, read. */
const own = (name: OwnPageName) => readOwnPage(CONTENT, name, readSiteFile(CONTENT));

/** How each collection that isn't one record a folder is read. */
const READ = {
  labels: () => [{ id: "labels", data: readLabels(CONTENT) }],
  toolkit: () => [{ id: "toolkit", data: toolkitOf(own("toolkit")) }],
  accessibility: () => [{ id: "accessibility", data: accessibilityOf(own("accessibility")) }],
  // The sample media records are joined to the site's own.
  media: () => [...mediaRecords(CONTENT), ...mediaRecords(SAMPLES)],
  projects: () => documents("project"),
  studio: () => documents("album"),
  hosted: () => documents("post"),
  pages: () => {
    const site = readSiteFile(CONTENT);
    const lookups = ownLookups(CONTENT, site);
    return (Object.keys(OWN_PAGES) as OwnPageName[]).map((name) => {
      const { data, body } = copyOf(own(name), site, lookups);
      return { id: `en/${name}`, data, body };
    });
  },
};

type Name = PlainCollection | keyof typeof READ;

const isPlain = (name: Name): name is PlainCollection =>
  (PLAIN as readonly string[]).includes(name);

/**
 * What every fresh import of this module shares: the repo's collections, each read the first time
 * it is asked for, and the ones a test put in their place (tests/helpers/content.ts sets them). They
 * live on globalThis because tests that re-import modules re-import this one too.
 */
interface Shared {
  readonly read: Map<Name, Entry<unknown>[]>;
  readonly overrides: Record<string, unknown>;
}
const { read, overrides } = ((
  globalThis as { astroContentForTests?: Shared }
).astroContentForTests ??= { read: new Map(), overrides: {} });

/** A collection of one record a folder: each its page's model. */
const plainCollection = (name: PlainCollection): Entry<unknown>[] => {
  const { dir, kinds, only } = RECORD_FOLDERS[name];
  return readFolders(CONTENT, dir, kinds, readSiteFile(CONTENT))
    .filter(only)
    .map((folder) => ({ id: folder.id, data: recordOf(folder) }));
};

/** Collections a test put in place of the repo's own. */
export { overrides };

/** A collection's entries; a single document is one entry named after its collection. */
export const getCollection = async (name: Name) => {
  const value = name in overrides ? overrides[name] : undefined;
  if (value !== undefined) return Array.isArray(value) ? value : [{ id: name, data: value }];
  return realCollection(name);
};

const realCollection = (name: Name): Entry<unknown>[] => {
  const held = read.get(name);
  if (held) return held;
  const found = isPlain(name) ? plainCollection(name) : (READ[name]() as Entry<unknown>[]);
  read.set(name, found);
  return found;
};

/** One entry by id. */
export const getEntry = async (name: Name, id: string) =>
  (await getCollection(name)).find((e) => e.id === id);

let markdown: Awaited<ReturnType<typeof createSatteriMarkdownProcessor>> | undefined;

/** A page entry's prose as a component. */
export const render = async (entry: { body?: string }) => {
  // Made on first use, without code highlighting (page prose has no code, and Shiki's WebAssembly
  // does not load under jsdom).
  markdown ??= await createSatteriMarkdownProcessor({
    ...MARKDOWN,
    syntaxHighlight: false,
    // The plugins type their own small slice of Sätteri's context.
  } as unknown as Parameters<typeof createSatteriMarkdownProcessor>[0]);
  const { code } = await markdown.render(entry.body ?? "");
  return { Content: createComponent(() => html`${unescapeHTML(code)}`) };
};
