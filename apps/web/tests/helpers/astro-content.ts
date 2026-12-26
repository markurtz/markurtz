// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// astro:content for the unit tests, which run outside Astro's content layer: the same collections,
// read from src/content/ with the same parsers and schemas (src/lib/content/files.ts), and page prose
// rendered with the same Markdown processor and plugins (src/lib/markdown.ts).
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { createComponent, render as html, unescapeHTML } from "astro/runtime/server/index.js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readCollections,
  readHosted,
  readPageDocs,
  readPages,
  readProjects,
  readRecords,
} from "../../src/lib/content/files";
import { PAGE_DIRS } from "../../src/lib/content/pages";
import { MARKDOWN } from "../../src/lib/markdown";

/** The site's content, wherever the tests run from (the repo's README tests run from the root). */
const CONTENT = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/content");

/** The sample media records the tests read with the real ones (tests/fixtures/<page path>/media.yaml). */
const SAMPLES = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");

/** The repo's collections, with the sample media records joined to its own. */
export const withSamples = (
  c: ReturnType<typeof readCollections>,
): ReturnType<typeof readCollections> => ({
  ...c,
  media: [...c.media, ...readRecords(SAMPLES)],
});

/**
 * What every fresh import of this module shares: the repo's collections, read once, and the ones a
 * test put in their place (tests/helpers/content.ts sets them). They live on globalThis because
 * tests that re-import modules re-import this one too.
 */
const shared = ((globalThis as { astroContentForTests?: Shared }).astroContentForTests ??= {
  collections: withSamples(readCollections(CONTENT)),
  pages: readPages(CONTENT),
  docs: {},
  overrides: {},
});
interface Shared {
  /** The collections that are page documents, each read the first time it is asked for. */
  readonly docs: { hosted?: unknown[]; projects?: unknown[]; studio?: unknown[] };
  readonly collections: ReturnType<typeof readCollections>;
  readonly pages: ReturnType<typeof readPages>;
  readonly overrides: Record<string, unknown>;
}
const { collections, pages, docs, overrides } = shared;

type Name = keyof typeof collections | "pages" | "hosted";

/** Collections a test put in place of the repo's own. */
export { overrides };

/** A collection's entries; a single document is one entry named after its collection. */
export const getCollection = async (name: Name) => {
  const value = name in overrides ? overrides[name] : undefined;
  if (value !== undefined) return Array.isArray(value) ? value : [{ id: name, data: value }];
  return realCollection(name);
};

const realCollection = (name: Name) => {
  if (name === "pages") return pages;
  // Albums, projects and hosted posts are their page documents, as Astro's collections hold them.
  if (name === "hosted") return (docs.hosted ??= readHosted(CONTENT));
  if (name === "projects") return (docs.projects ??= readProjects(CONTENT));
  if (name === "studio") return (docs.studio ??= readPageDocs(CONTENT, PAGE_DIRS.albums));
  // The site's posts collection is the external posts; the content module adds the hosted ones.
  if (name === "posts") return collections.posts.filter((p) => !p.data.hosted);
  const value = collections[name];
  return Array.isArray(value) ? value : [{ id: name, data: value }];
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
