// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// A page document's Markdown as HTML, with the site's plugins.
import { describe, expect, test } from "vitest";
import { md } from "../../../src/lib/md";

describe("md", { tags: ["sanity"] }, () => {
  test("Markdown, held marks and links elsewhere; nothing gives nothing", async () => {
    expect(await md("Hello *there*.")).toBe("<p>Hello <em>there</em>.</p>");
    expect(await md("A ⟦guess⟧.")).toContain('class="tbd"');
    expect(await md("[x](https://example.com)")).toContain('rel="noopener"');
    expect(await md(undefined)).toBe("");
  });
});
