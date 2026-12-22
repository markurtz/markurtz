// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lighthouse checks a named set of pages, one of each kind (home, a list, prose, an album and
// the professional hub), and each is a page the site builds: a route under src/pages, and for an
// album, its content file.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const CONFIG = "lighthouserc.json";

/** The page source, and the content file for a dynamic route, behind one address's path. */
export const sourcesOf = (path: string): string[] => {
  const parts = path
    .replace(/^\/|\/$/g, "")
    .split("/")
    .filter(Boolean);
  if (parts.length === 0) return ["src/pages/index.astro"];
  if (parts[0] === "studio" && parts[1] === "albums" && parts.length === 3)
    return [
      "src/pages/studio/albums/[slug]/index.astro",
      `src/content/studio/albums/${parts[2]}/page.yaml`,
    ];
  const base = `src/pages/${parts.join("/")}`;
  return [existsSync(`${base}/index.astro`) ? `${base}/index.astro` : `${base}.astro`];
};

describe("Lighthouse's pages", { tags: ["smoke"] }, () => {
  const urls =
    (JSON.parse(readFileSync(CONFIG, "utf8")) as { ci: { collect: { url?: string[] } } }).ci.collect
      .url ?? [];

  test("are named, five of them", () => {
    expect(urls).toHaveLength(5);
  });

  test.each(urls)("%s is a page the site builds", (url) => {
    expect(sourcesOf(new URL(url).pathname).filter((f) => !existsSync(f))).toEqual([]);
  });
});

describe("sourcesOf", { tags: ["sanity"] }, () => {
  test("maps the home page, a folder page, a file page and an album", () => {
    expect(sourcesOf("/")).toEqual(["src/pages/index.astro"]);
    expect(sourcesOf("/blog/")).toEqual(["src/pages/blog/index.astro"]);
    expect(sourcesOf("/about/")).toEqual(["src/pages/about.astro"]);
    expect(sourcesOf("/studio/albums/x/")).toEqual([
      "src/pages/studio/albums/[slug]/index.astro",
      "src/content/studio/albums/x/page.yaml",
    ]);
  });
});
