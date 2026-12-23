// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site holds no editing code: the Site manager (tools/manage) passes its toolbar app and its
// addresses to the site's dev server when `manage` starts it, so nothing in apps/web names the
// tool, the dev toolbar's app API or the tool's addresses. Its docs may say where the tool is.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

/** What only the Site manager's code would name. */
const TOOL = [
  /@markurtz\/manage\b/,
  /\btools\/manage\b/,
  /\bastro\/toolbar\b/,
  /\b(?:addDevToolbarApp|defineToolbarApp)\b/,
  /\/_manage\b/,
];

/** The site's own files that hold code: everything but its docs, pictures and content words. */
const SITE = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "apps/web"],
  { encoding: "utf8" },
)
  .split("\n")
  .filter((f) => /\.([cm]?[jt]sx?|astro|json|jsonc|css)$/.test(f));

/** What a file names of the tool. */
const toolIn = (text: string): string[] =>
  TOOL.flatMap((name) => text.match(name)?.slice(0, 1) ?? []);

describe("the site holds no editing code", { tags: ["sanity"] }, () => {
  test("the rule catches the tool's package, its toolbar app and its addresses", () => {
    expect(toolIn('import { siteManager } from "@markurtz/manage/site";')).toEqual([
      "@markurtz/manage",
    ]);
    expect(toolIn('import { defineToolbarApp } from "astro/toolbar";')).toEqual([
      "astro/toolbar",
      "defineToolbarApp",
    ]);
    expect(toolIn('fetch("/_manage/api/site/page")')).toEqual(["/_manage"]);
    expect(toolIn("devToolbar: { enabled: false },")).toEqual([]);
  });

  test("no file of the site's names the Site manager", () => {
    expect(SITE.length).toBeGreaterThan(0);
    const bad = SITE.flatMap((f) => toolIn(readFileSync(f, "utf8")).map((name) => `${f}: ${name}`));
    expect(bad).toEqual([]);
  });
});
