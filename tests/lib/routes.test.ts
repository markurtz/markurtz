// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { content } from "../../src/lib/content";
import { embedPaths, publicPaths, routeMeta, routes } from "../../src/lib/routes";
import { itemPath, studioItemsOf } from "../../src/lib/studio";

describe("routes @smoke", () => {
  test("every path is unique and is a folder", () => {
    const paths = [...routes.map((r) => r.path), ...embedPaths];
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(p === "" || p.endsWith("/")).toBe(true);
  });

  test("every page has a title, and every indexed page but Home a description", () => {
    expect(routes.filter((r) => !r.title)).toEqual([]);
    expect(routes.filter((r) => !r.home && !r.noindex && !r.description)).toEqual([]);
  });

  test("the sitemap's paths leave out embeds and the link-expired page", () => {
    expect(publicPaths().some((p) => p.startsWith("embed/"))).toBe(false);
    expect(publicPaths()).not.toContain("link-expired/");
  });

  test("every Studio item has a page and an embed page", () => {
    for (const s of content.studio)
      for (const which of studioItemsOf(s)) {
        expect(routeMeta(itemPath(s, which)).current).toBe("studio/");
        expect(embedPaths).toContain(`embed/${itemPath(s, which)}`);
      }
  });

  test("an unknown path fails loudly", () => {
    expect(() => routeMeta("nowhere/")).toThrow(/No route/);
  });
});
