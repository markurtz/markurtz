// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What counts as content, which decides whether a change goes live with no release.
import { describe, expect, test } from "vitest";
import { CONTENT_PATHS, contentOnly, isContent } from "../../../scripts/content.mjs";

describe("isContent", { tags: ["sanity"] }, () => {
  test.each([
    ["apps/web/src/content/blog/a.md", true],
    ["apps/web/src/content/studio/trip/page.yaml", true],
    // The folder itself is no file in it, and a folder that only starts the same is another.
    ["apps/web/src/content", false],
    ["apps/web/src/content-extra/a.yaml", false],
    ["apps/web/src/lib/content/schema.ts", false],
    ["content/a.md", false],
    ["", false],
  ])("%s", (file, content) => {
    expect(isContent(file)).toBe(content);
  });

  test("every content folder is named from the repository's root, with no trailing slash", () => {
    expect(CONTENT_PATHS.length).toBeGreaterThan(0);
    expect(CONTENT_PATHS.filter((dir) => /^\/|\/$/.test(dir))).toEqual([]);
  });
});

describe("contentOnly", { tags: ["sanity"] }, () => {
  test("is a change to content and nothing else; no change at all is not one", () => {
    expect(contentOnly(["apps/web/src/content/blog/a.md"])).toBe(true);
    expect(contentOnly(["apps/web/src/content/blog/a.md", "README.md"])).toBe(false);
    expect(contentOnly([])).toBe(false);
  });
});
