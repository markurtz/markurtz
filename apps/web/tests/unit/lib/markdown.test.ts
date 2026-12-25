// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Markdown plugins: held marks shown as the rest of the site shows them, and other sites'
// links opened with rel="noopener".
import { describe, expect, test, vi } from "vitest";
import { markHeld } from "../../../src/lib/held";
import {
  externalLinks,
  heldMarks,
  MARKDOWN,
  TABLE_BOX,
  tableBoxes,
} from "../../../src/lib/markdown";
import { md } from "../../../src/lib/md";

/** A visitor context that records what the plugins asked for. */
const context = () => ({
  replaceNode: vi.fn<(node: unknown, replacement: unknown) => void>(),
  setProperty: vi.fn<(node: unknown, name: string, value: unknown) => void>(),
  wrapNode: vi.fn<(node: unknown, parent: unknown) => void>(),
});

describe("held marks in Markdown", { tags: ["sanity"] }, () => {
  test("text with a mark becomes the site's markers, escaped first", () => {
    const ctx = context();
    const node = { value: `Fish & <chips> "now" ${"⟦"}guess${"⟧"}` };
    heldMarks.text(node, ctx);
    expect(ctx.replaceNode).toHaveBeenCalledWith(node, {
      raw: markHeld(`Fish &amp; &lt;chips&gt; &quot;now&quot; ${"⟦"}guess${"⟧"}`),
      mdxExpressions: false,
    });
  });

  test("text with no mark is left alone, however often it runs", () => {
    const ctx = context();
    heldMarks.text({ value: "plain" }, ctx);
    heldMarks.text({ value: "plain" }, ctx);
    expect(ctx.replaceNode).not.toHaveBeenCalled();
  });
});

describe("links to other sites", { tags: ["sanity"] }, () => {
  test.each([
    ["https://example.com", true],
    ["http://example.com", true],
    ["../blog/", false],
    ["mailto:me@example.com", false],
    [undefined, false],
  ])("%s gets noopener: %s", (href, want) => {
    const ctx = context();
    const node = { properties: href === undefined ? {} : { href } };
    externalLinks.element.visit(node, ctx);
    expect(ctx.setProperty.mock.calls).toEqual(want ? [[node, "rel", ["noopener"]]] : []);
  });

  test("the processor uses both plugins and keeps straight quotes", () => {
    expect(MARKDOWN).toEqual({
      features: { smartPunctuation: false },
      mdastPlugins: [heldMarks],
      hastPlugins: [externalLinks, tableBoxes],
    });
  });
});

describe("tables in prose", { tags: ["sanity"] }, () => {
  test("a table sits in a box that scrolls, and stays a table", async () => {
    const html = await md("| Tool | Use |\n| --- | --- |\n| Saw | Cuts |\n\nAfter.");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const box = doc.querySelector("table")?.parentElement;
    expect(box?.tagName).toBe("DIV");
    expect(box?.className).toBe(TABLE_BOX);
    expect(doc.querySelectorAll("table th")).toHaveLength(2);
    expect(doc.body.lastElementChild?.textContent).toBe("After.");
  });
});
