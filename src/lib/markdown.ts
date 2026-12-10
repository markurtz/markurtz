// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Markdown plugins for page prose and posts: held marks shown as in the rest of the site
 * (src/lib/held.ts), and links to other sites opened with `rel="noopener"`.
 *
 * @module
 */

import { HELD, markHeld } from "./held.ts";

/** The parts of Sätteri's visitor context the plugins use (its plugins are plain objects). */
interface Context {
  replaceNode(node: object, replacement: { raw: string; mdxExpressions: false }): void;
  setProperty(node: object, key: string, value: unknown): void;
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** Escapes text for HTML. */
const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => ENTITIES[c] as string);

// held-guard: ignore-file (the plugin shows the marks; release.mjs skips this file)

/**
 * Shows held marks in Markdown: a text node with a `⟦guess⟧` or `[confirm …]` becomes the same
 * markers the rest of the site uses. Marks inside link titles and image text stay plain.
 */
export const heldMarks = {
  name: "held-marks",
  text(node: { value: string }, ctx: Context): void {
    HELD.lastIndex = 0;
    if (HELD.test(node.value))
      ctx.replaceNode(node, { raw: markHeld(escape(node.value)), mdxExpressions: false });
  },
};

/** Opens links to other sites with `rel="noopener"`. */
export const externalLinks = {
  name: "external-links",
  element: {
    filter: ["a"],
    visit(node: { properties: Record<string, unknown> }, ctx: Context): void {
      const href = node.properties["href"];
      if (typeof href === "string" && /^https?:\/\//.test(href))
        ctx.setProperty(node, "rel", ["noopener"]);
    },
  },
};

/** The Markdown processor's options: the plugins above, and straight quotes left straight. */
export const MARKDOWN = {
  features: { smartPunctuation: false },
  mdastPlugins: [heldMarks],
  hastPlugins: [externalLinks],
};
