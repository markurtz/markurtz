// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// astro:content for the unit tests, which run outside Astro's content layer: the same collections,
// read from content/ with the same parsers and schemas (src/lib/content/files.ts), and page prose
// rendered with the same Markdown processor and plugins (src/lib/markdown.ts).
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { createComponent, render as html, unescapeHTML } from "astro/runtime/server/index.js";
import { readCollections, readHosted, readPages } from "../../src/lib/content/files";
import { MARKDOWN } from "../../src/lib/markdown";

const collections = readCollections();
const pages = readPages();

/** A collection's entries; a single document is one entry named after its collection. */
export const getCollection = async (name: keyof typeof collections | "pages" | "hosted") => {
  if (name === "pages") return pages;
  if (name === "hosted") return readHosted();
  const value = collections[name];
  return Array.isArray(value) ? value : [{ id: name, data: value }];
};

/** One entry by id. */
export const getEntry = async (name: keyof typeof collections | "pages" | "hosted", id: string) =>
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
