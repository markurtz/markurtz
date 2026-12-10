// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Shared setup for the browser tests (browser map, test pass N-035):
// - `test` checks each test's intent and cadence tags (N-038, N-099) and answers the media host
//   and YouTube's thumbnails from local images, so every run is offline (N-028). A request to any
//   other outside host fails the test. A test tagged @live loads the real media host instead.
// - `pageTable()` is every page in the built sitemap, in both themes (N-022, N-092).
// - `watchCsp()` and `axeViolations()` are the per-page checks.
import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { test as base, expect, type Page, type Route } from "@playwright/test";
import sharp from "sharp";
import { siteConfig } from "../../src/site.config";
import { tagProblem } from "./tags";

export { expect };

/** The themes every page is checked in. */
/** The dev server's port (playwright.config.ts starts it; tests/e2e/dev-server.spec.ts opens it). */
export const DEV_PORT = 4322;

export const THEMES = ["light", "dark"] as const;

/** axe's WCAG 2.2 AA rule tags (0.1.0 public-site N-066). */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Hosts answered from local images instead of the network. */
const IMAGE_HOSTS = new Set([new URL(siteConfig.media).host, "i.ytimg.com"]);

/** Hosts a page may reach without the test failing (YouTube's player loads only when clicked). */
const LOCAL = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

let images: Promise<Record<string, Buffer>> | undefined;
/** One small image of each kind the media host serves. */
const fixtureImages = (): Promise<Record<string, Buffer>> =>
  (images ??= (async () => {
    const picture = sharp({
      create: { width: 480, height: 320, channels: 3, background: "#2c7a78" },
    });
    return {
      webp: await picture.clone().webp().toBuffer(),
      jpg: await picture.clone().jpeg().toBuffer(),
    };
  })());

const TYPES: Record<string, string> = { webp: "image/webp", jpg: "image/jpeg" };

/** Answers an image request from the fixtures, or with a 404 for anything else. */
const answer = async (route: Route): Promise<void> => {
  const ext = /\.(webp|jpe?g)(\?|$)/.exec(route.request().url())?.[1]?.replace("jpeg", "jpg");
  const body = ext ? (await fixtureImages())[ext] : undefined;
  if (!ext || !body) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, contentType: TYPES[ext] as string, body });
};

/**
 * Routes a page's requests: local addresses pass, the image hosts get fixtures (or, with `live`,
 * the network), and any other outside request is stopped and returned for the test to fail on.
 */
export const offlineMedia = async (page: Page, live = false): Promise<string[]> => {
  const outside: string[] = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "data:" || LOCAL.test(url.host)) return route.continue();
    if (IMAGE_HOSTS.has(url.host)) return live ? route.continue() : answer(route);
    outside.push(url.href);
    return route.abort("blockedbyclient");
  });
  return outside;
};

/** Records every Content Security Policy violation on a page, from before its first script. */
export const watchCsp = async (page: Page): Promise<() => Promise<string[]>> => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = seen;
    document.addEventListener("securitypolicyviolation", (e) =>
      seen.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  return () =>
    page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);
};

/** The page's axe violations at WCAG 2.2 AA, one line each. */
export const axeViolations = async (page: Page): Promise<string[]> =>
  (await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()).violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );

/** Every page the built sitemap lists, by path under the base (`""` is home). */
export const sitemapPages = (dir = "out"): string[] =>
  [...readFileSync(`${dir}/sitemap.xml`, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) =>
    new URL(m[1] as string).pathname.replace(/^\//, ""),
  );

/** Every sitemap page in both themes. */
export const pageTable = (dir = "out"): [string, (typeof THEMES)[number]][] =>
  sitemapPages(dir).flatMap((path) =>
    THEMES.map((theme) => [path, theme] as [string, (typeof THEMES)[number]]),
  );

/** The browser tests' `test`: tags checked, media answered offline, outside requests caught. */
export const test = base.extend<{ outside: string[] }>({
  outside: [
    async ({ page }, use, info) => {
      const tags = info.tags.map((t) => t.replace(/^@/, ""));
      const problem = tagProblem(tags.filter((t) => t !== "live"));
      if (problem) throw new Error(`"${info.title}" ${problem} (tests/README.md)`);
      const outside = await offlineMedia(page, tags.includes("live"));
      await use(outside);
      expect(outside, "requests to outside hosts").toEqual([]);
    },
    { auto: true },
  ],
});
