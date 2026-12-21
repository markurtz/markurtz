// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page document's Markdown (its intro, a section's words, a text block or a note) as HTML, with
 * the site's own Markdown processor and plugins (src/lib/markdown.ts), at build.
 *
 * @module
 */

import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { MARKDOWN } from "./markdown.ts";

let processor: Promise<Awaited<ReturnType<typeof createSatteriMarkdownProcessor>>> | undefined;

/**
 * Some Markdown as HTML. Page words hold no code, so code isn't highlighted.
 *
 * @param text The Markdown; none gives an empty string.
 */
export const md = async (text: string | undefined): Promise<string> => {
  if (!text) return "";
  processor ??= createSatteriMarkdownProcessor({
    ...MARKDOWN,
    syntaxHighlight: false,
    // The plugins type their own small slice of Sätteri's context.
  } as unknown as Parameters<typeof createSatteriMarkdownProcessor>[0]);
  return (await (await processor).render(text)).code.trim();
};
