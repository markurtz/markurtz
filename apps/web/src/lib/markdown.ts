// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Markdown plugins for page prose and posts: held marks shown as in the rest of the site
 * (src/lib/held.ts), and links to other sites opened with `rel="noopener"`.
 *
 * @module
 */

import { esc } from "./escape.ts";
import { hasHeld, markHeld } from "./held.ts";

/** The parts of Sätteri's visitor context the plugins use (its plugins are plain objects). */
interface Context {
  replaceNode(node: object, replacement: { raw: string; mdxExpressions: false }): void;
  setProperty(node: object, key: string, value: unknown): void;
  wrapNode(node: object, parent: object): void;
}

// held-guard: ignore-file (the plugin shows the marks; release.mjs skips this file)

/**
 * Shows held marks in Markdown: a text node with a `⟦guess⟧` or `[confirm …]` becomes the same
 * markers the rest of the site uses. Marks inside link titles and image text stay plain.
 */
export const heldMarks = {
  name: "held-marks",
  text(node: { value: string }, ctx: Context): void {
    if (hasHeld(node.value))
      ctx.replaceNode(node, { raw: markHeld(esc(node.value)), mdxExpressions: false });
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

/** The class of the box a table in prose sits in (src/styles/site/12-articles.css). */
export const TABLE_BOX = "prose-table";

/**
 * Puts each table in a box that scrolls sideways on a narrow screen, so the table itself stays a
 * table: one drawn as a block to scroll is no longer read out as a table by some screen readers.
 */
export const tableBoxes = {
  name: "table-boxes",
  element: {
    filter: ["table"],
    visit(node: object, ctx: Context): void {
      ctx.wrapNode(node, {
        type: "element",
        tagName: "div",
        properties: { className: [TABLE_BOX] },
        children: [],
      });
    },
  },
};

/** The Markdown processor's options: the plugins above, and straight quotes left straight. */
export const MARKDOWN = {
  features: { smartPunctuation: false },
  mdastPlugins: [heldMarks],
  hastPlugins: [externalLinks, tableBoxes],
};
