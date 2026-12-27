// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Markdown plugins: held marks shown as the rest of the site shows them, and other sites'
// links opened with rel="noopener".
import { describe, expect, test } from "vitest";
import { markHeld } from "../../../src/lib/held";
import { md } from "../../../src/lib/md";

describe("held marks in Markdown", { tags: ["sanity"] }, () => {
  test("text with a mark becomes the site's markers, escaped first; other text is left alone", async () => {
    const html = await md(`Fish & chips, "now" ${"⟦"}guess${"⟧"}`);
    expect(html).toContain('Fish &amp; chips, "now" ');
    expect(html).toContain(markHeld(`${"⟦"}guess${"⟧"}`));
    expect(await md("plain")).toContain("<p>plain</p>");
  });
});

describe("links to other sites", { tags: ["sanity"] }, () => {
  test.each([
    ["https://example.com", true],
    ["http://example.com", true],
    ["../blog/", false],
    ["mailto:me@example.com", false],
  ])("%s gets noopener: %s", async (href, want) => {
    const html = await md(`[there](${href})`);
    expect(html).toContain(`href="${href}"`);
    expect(html.includes('rel="noopener"')).toBe(want);
  });

  test("quotes stay straight", async () => {
    expect(await md(`It's "fine"`)).not.toMatch(/[“”‘’]/);
  });
});

describe("tables in prose", { tags: ["sanity"] }, () => {
  test("a table sits in a box that scrolls, and stays a table", async () => {
    const html = await md("| Tool | Use |\n| --- | --- |\n| Saw | Cuts |\n\nAfter.");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const box = doc.querySelector("table")?.parentElement;
    expect(box?.tagName).toBe("DIV");
    expect(box?.className).toBe("prose-table");
    expect(doc.querySelectorAll("table th")).toHaveLength(2);
    expect(doc.body.lastElementChild?.textContent).toBe("After.");
  });
});
