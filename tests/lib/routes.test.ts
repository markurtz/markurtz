// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { pageContext } from "../../src/lib/html";
import { renderPage } from "../../src/lib/layout";
import { embedRoutes, publicPaths, routes } from "../../src/lib/pages/routes";

const built = routes.map((r) => ({
  path: r.path,
  doc: renderPage(pageContext(r.path), r.build(pageContext(r.path))),
}));

describe("routes @smoke", () => {
  test("every path is unique and is a folder", () => {
    const paths = [...routes, ...embedRoutes].map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(p === "" || p.endsWith("/")).toBe(true);
  });

  test.each(built)("/$path has one h1, a title and a description", ({ doc }) => {
    expect(doc.body.match(/<h1\b/g)?.length).toBe(1);
    expect(doc.head).toMatch(/<title>[^<]+<\/title>/);
    expect(doc.head).toMatch(/<meta name="description" content="[^"]+">/);
  });

  test.each(built)("/$path links only relatively inside the site", ({ doc }) => {
    const absolute = [...doc.body.matchAll(/\s(?:href|src)="([^"]*)"/g)]
      .map((m) => m[1] ?? "")
      .filter((u) => u.startsWith("/"));
    expect(absolute).toEqual([]);
  });

  test.each(built)("/$path shows no raw held mark", ({ doc }) => {
    expect(doc.head).not.toMatch(/⟦|\[confirm/);
    expect(doc.body.replace(/<span class="tbd tbd--ask">\[confirm[^<]*<\/span>/g, "")).not.toMatch(
      /⟦|\[confirm/,
    );
  });

  test("the sitemap's paths leave out embeds and the link-expired page", () => {
    const paths = publicPaths();
    expect(paths).toContain("");
    expect(paths.some((p) => p.startsWith("embed/") || p === "link-expired/")).toBe(false);
  });

  test("every embed page links back to its item's page", () => {
    for (const r of embedRoutes) {
      const embed = r.build(pageContext(r.path));
      expect(embed.href.endsWith(r.path.replace(/^embed\//, ""))).toBe(true);
      expect(embed.media).toMatch(/<(img|video)\b/);
    }
  });
});
