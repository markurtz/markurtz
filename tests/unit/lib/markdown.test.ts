// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The Markdown plugins: held marks shown as the rest of the site shows them, and other sites'
// links opened with rel="noopener".
import { describe, expect, test, vi } from "vitest";
import { markHeld } from "../../../src/lib/held";
import { externalLinks, heldMarks, MARKDOWN } from "../../../src/lib/markdown";

/** A visitor context that records what the plugins asked for. */
const context = () => ({
  replaceNode: vi.fn<(node: unknown, replacement: unknown) => void>(),
  setProperty: vi.fn<(node: unknown, name: string, value: unknown) => void>(),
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
      hastPlugins: [externalLinks],
    });
  });
});
