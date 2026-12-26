// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every built page, with no browser: valid HTML; every internal link and anchor resolves, and so
// does every srcset entry and video poster; the CSP meta tag holds every inline script's hash;
// every page search engines may index has one canonical link, to its own address; and the Studio
// builds no page for a photo that isn't uploaded, and shows nothing about tags while no photo has
// one.
// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { HtmlValidate } from "html-validate";
import { describe, expect, test } from "vitest";
import { siteConfig } from "../../src/site.config";
import { builtSite, localPath, OFFLINE_MEDIA, sitemapPaths, type BuiltPage } from "../helpers/site";

const site = builtSite();
const PAGES: readonly BuiltPage[] = [...site.pages.values()];

/** The original a post brought over from elsewhere links to, if the page is one. */
const firstRan = (page: BuiltPage): string | undefined =>
  page.doc.querySelector("a[data-first-ran]")?.getAttribute("href") ?? undefined;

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
  test.each(PAGES.map((p) => [p.path || "/", p] as const))("%s is valid HTML", async (_, page) => {
    const report = await validator.validateString(page.html);
    const found = report.results.flatMap((r) =>
      r.messages.map((m) => `${m.line}:${m.column} ${m.ruleId}: ${m.message}`),
    );
    expect(found).toEqual([]);
  });

  test.each(PAGES.map((p) => [p.path || "/", p] as const))(
    "%s links only to built files and anchors that exist",
    (_, page) => {
      const broken: string[] = [];
      for (const el of page.doc.querySelectorAll<HTMLElement>("[href], [src]")) {
        const href = el.getAttribute("href") ?? el.getAttribute("src");
        if (!href || /^(mailto|tel|data|javascript):/.test(href)) continue;
        const path = localPath(site, page.path, href);
        if (path === undefined) continue;
        if (!site.has(path)) {
          broken.push(href);
          continue;
        }
        const hash = new URL(href, "http://x/").hash.slice(1);
        if (!hash) continue;
        // A page is kept by its folder, however the link names it: `about`, `about/` or its file.
        const folder = path.replace(/index\.html$/, "");
        const into = site.pages.get(folder) ?? site.pages.get(`${folder}/`);
        if (into && !into.doc.getElementById(decodeURIComponent(hash))) broken.push(href);
      }
      expect(broken).toEqual([]);
    },
  );

  test.each(PAGES.map((p) => [p.path || "/", p] as const))(
    "%s carries the CSP, which holds every inline script's and style's hash",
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
      // Each hash is in the list for its own kind: a script's among the scripts, a style's among
      // the styles.
      const listed = (kind: string): string =>
        csp.split(";").find((d) => d.trim().startsWith(`${kind} `)) ?? "";
      const unlisted = inline
        .filter(
          (e) =>
            !listed(e.tagName === "STYLE" ? "style-src" : "script-src").includes(
              hashOf(e.textContent ?? ""),
            ),
        )
        .map((e) => `${e.tagName.toLowerCase()}: ${(e.textContent ?? "").slice(0, 60)}`);
      expect(unlisted).toEqual([]);
      // No policy here allows a style attribute, so a page that writes one loses that style.
      expect(page.doc.querySelectorAll("[style]")).toHaveLength(0);
    },
  );

  test("every listed page's canonical starts with the site address, or names the original a moved post links", () => {
    const wrong = PAGES.filter((p) => !noindex(p))
      .map((p) => [
        p.path,
        p.doc.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "",
        firstRan(p),
      ])
      .filter(([, href, original]) => !href?.startsWith(siteConfig.url) && href !== original);
    expect(wrong).toEqual([]);
    expect(siteConfig.url).toBe("https://markurtz.com/");
  });
});

/** Where a page's images and posters may come from besides its own built files. */
const REMOTE = [OFFLINE_MEDIA, "https://i.ytimg.com/"];

/** Every address a page's srcset entries and video posters name. */
const mediaRefs = (page: BuiltPage): string[] => [
  ...[...page.doc.querySelectorAll("[srcset]")].flatMap((el) =>
    (el.getAttribute("srcset") ?? "")
      .split(",")
      .map((c) => c.trim().split(/\s+/)[0] ?? "")
      .filter(Boolean),
  ),
  ...[...page.doc.querySelectorAll("video")].map((v) => v.getAttribute("poster") ?? ""),
];

/** The srcset entries and posters of a page that point at nothing built and at no media host. */
const brokenRefs = (page: BuiltPage): string[] =>
  mediaRefs(page).filter((ref) => {
    if (ref === "") return true;
    if (REMOTE.some((r) => ref.startsWith(r))) return false;
    const path = localPath(site, page.path, ref);
    return path === undefined || !site.has(path);
  });

/** Whether a page asks search engines to leave it out. */
const noindex = (page: BuiltPage): boolean =>
  /noindex/.test(page.doc.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "");

describe("the built pages' images and canonical links", { tags: ["regression"] }, () => {
  test.each(PAGES.map((p) => [p.path || "/", p] as const))(
    "%s: every srcset entry and video poster is a built file or on the media host",
    (_, page) => {
      expect(brokenRefs(page)).toEqual([]);
    },
  );

  test("the check finds srcset entries to follow, and catches a missing file or poster", () => {
    expect(PAGES.flatMap(mediaRefs).length).toBeGreaterThan(10);
    const doc = new DOMParser().parseFromString(
      '<img srcset="/_astro/gone.webp 400w, /favicon.svg 800w"><video poster=""></video>',
      "text/html",
    );
    expect(brokenRefs({ ...(PAGES[0] as BuiltPage), path: "", doc })).toEqual([
      "/_astro/gone.webp",
      "",
    ]);
  });

  test.each(PAGES.filter((p) => !noindex(p)).map((p) => [p.path || "/", p] as const))(
    "%s has one canonical link, to its own address or a moved post's original",
    (_, page) => {
      const links = page.doc.querySelectorAll('link[rel="canonical"]');
      expect(links).toHaveLength(1);
      expect(links[0]?.getAttribute("href")).toBe(
        firstRan(page) ?? `${siteConfig.url}${page.path}`,
      );
    },
  );
});

describe("the built Studio", { tags: ["regression"] }, () => {
  test("an album with nothing uploaded has no photo or embed pages and stays out of the sitemap", () => {
    const listed = sitemapPaths(site, siteConfig.url);
    for (const which of ["01", "film"]) {
      expect(site.has(`studio/albums/burning-man-2026/${which}/`)).toBe(false);
      expect(site.has(`embed/studio/albums/burning-man-2026/${which}/`)).toBe(false);
    }
    expect(listed.filter((p) => p.startsWith("studio/albums/burning-man-2026/"))).toEqual([
      "studio/albums/burning-man-2026/",
    ]);
    expect(site.has("studio/albums/antarctica/01/")).toBe(true);
    expect(listed).toContain("studio/albums/antarctica/01/");
  });

  test("with no photo tagged yet, no Studio page shows anything about tags", () => {
    const studio = site.pages.get("studio/") as BuiltPage;
    expect(studio.doc.querySelector("select[name=tag], [data-tag-results]")).toBeNull();
    const photos = [...site.pages.entries()].filter(([p]) =>
      /^studio\/albums\/[^/]+\/\d+\/$/.test(p),
    );
    expect(photos.length).toBeGreaterThan(0);
    for (const [, page] of photos) expect(page.doc.querySelector(".item-tags")).toBeNull();
  });

  test("Antarctica, the album with photos, leads its year on Studio; Home leads with the newest top-priority album", () => {
    const studio = site.pages.get("studio/") as BuiltPage;
    expect(studio.doc.querySelector("#y-2024 article.gc a")?.getAttribute("href")).toBe(
      "../studio/albums/antarctica/",
    );
    const home = site.pages.get("") as BuiltPage;
    const row = home.doc.querySelector("#captured-on-the-road-h")?.closest("section");
    // Home's picks, the album with photos first.
    expect(row?.querySelector(".hm-row a[href^='studio/']")?.getAttribute("href")).toBe(
      "studio/albums/antarctica/",
    );
  });
});
