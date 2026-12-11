// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every built page, with no browser (integration map rows 1, 2, 3 and 9): valid HTML; every
// internal link and anchor resolves; the CSP meta tag holds every inline script's hash; every
// canonical starts with the site address.
// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { HtmlValidate } from "html-validate";
import { describe, expect, test } from "vitest";
import { siteConfig } from "../../src/site.config";
import { builtSite, localPath, sitemapPaths, type BuiltPage } from "../helpers/site";

const site = builtSite();
const PAGES: readonly BuiltPage[] = [...site.pages.values()];

/** html-validate's recommended rules, less the ones this site's markup answers otherwise. */
const validator = new HtmlValidate({
  extends: ["html-validate:recommended"],
  rules: {
    // Lists styled without bullets keep role="list", or Safari's VoiceOver stops announcing them.
    "no-redundant-role": "off",
    // The search box filters as it is typed in, and Enter submits its one field without a button.
    "wcag/h32": "off",
  },
});

const hashOf = (text: string): string =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

describe("the built pages", { tags: ["sanity"] }, () => {
  test.each(PAGES.map((p) => [p.path || "/", p] as const))(
    "%s is valid HTML (test pass N-021)",
    async (_, page) => {
      const report = await validator.validateString(page.html);
      const found = report.results.flatMap((r) =>
        r.messages.map((m) => `${m.line}:${m.column} ${m.ruleId}: ${m.message}`),
      );
      expect(found).toEqual([]);
    },
  );

  test.each(PAGES.map((p) => [p.path || "/", p] as const))(
    "%s links only to built files and anchors that exist (test pass N-021)",
    (_, page) => {
      const broken: string[] = [];
      for (const el of page.doc.querySelectorAll<HTMLElement>("[href], [src]")) {
        const href = el.getAttribute("href") ?? el.getAttribute("src");
        if (!href || /^(mailto|tel|data|javascript):/.test(href)) continue;
        const path = localPath(site, page.path, href);
        if (path === undefined) continue;
        const target = path.replace(/#.*$/, "");
        if (!site.has(target)) {
          broken.push(href);
          continue;
        }
        const hash = new URL(href, "http://x/").hash.slice(1);
        if (!hash) continue;
        const into = site.pages.get(target) ?? (target === page.path ? page : undefined);
        if (into && !into.doc.getElementById(decodeURIComponent(hash))) broken.push(href);
      }
      expect(broken).toEqual([]);
    },
  );

  test.each(PAGES.map((p) => [p.path || "/", p] as const))(
    "%s carries the CSP, which holds every inline script's and style's hash (0.1.0 release N-100, site-source N-090)",
    (_, page) => {
      const csp =
        page.doc
          .querySelector('meta[http-equiv="Content-Security-Policy"]')
          ?.getAttribute("content") ?? "";
      // the site's pages allow their own files; a photo embed allows nothing by default
      expect(csp).toMatch(/default-src '(self|none)'/);
      // Data blocks (JSON-LD, the client strings) are never run, so the CSP need not list them.
      const inline = [
        ...page.doc.querySelectorAll("style"),
        ...[...page.doc.querySelectorAll("script:not([src])")].filter(
          (s) => !/json/.test(s.getAttribute("type") ?? ""),
        ),
      ];
      const unlisted = inline
        .map((e) => hashOf(e.textContent ?? ""))
        .filter((h) => !csp.includes(h));
      expect(unlisted).toEqual([]);
    },
  );

  test("launch N-091, site-source N-092: every canonical starts with the site address", () => {
    const wrong = PAGES.map(
      (p) => p.doc.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "",
    ).filter((href) => href && !href.startsWith(siteConfig.url));
    expect(wrong).toEqual([]);
    expect(siteConfig.url).toBe("https://markurtz.com/");
  });
});

describe("the built Studio", { tags: ["regression"] }, () => {
  test("an album with nothing uploaded has no photo or embed pages and stays out of the sitemap", () => {
    const listed = sitemapPaths(site, siteConfig.url);
    for (const which of ["1", "film"]) {
      expect(site.has(`studio/burning-man-2026/${which}/`)).toBe(false);
      expect(site.has(`embed/studio/burning-man-2026/${which}/`)).toBe(false);
    }
    expect(listed.filter((p) => p.startsWith("studio/burning-man-2026/"))).toEqual([
      "studio/burning-man-2026/",
    ]);
    expect(site.has("studio/antarctica/1/")).toBe(true);
    expect(listed).toContain("studio/antarctica/1/");
  });

  test("Antarctica, the album with photos, leads the Studio's featured band and the home row", () => {
    const studio = site.pages.get("studio/") as BuiltPage;
    expect(studio.doc.querySelector("[data-pinned] a")?.getAttribute("href")).toBe(
      "../studio/antarctica/",
    );
    const home = site.pages.get("") as BuiltPage;
    const row = home.doc.querySelector("#road-h")?.closest("section");
    expect(row?.querySelector(".hm-row a[href^='studio/']")?.getAttribute("href")).toBe(
      "studio/antarctica/",
    );
  });
});
