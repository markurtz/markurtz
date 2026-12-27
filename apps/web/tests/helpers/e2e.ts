// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Shared setup for the browser tests:
// - `test` checks each test's intent and cadence tags and answers the media host
//   and YouTube's thumbnails from local images, so every run is offline. A request to any
//   other outside host fails the test, and so does an uncaught error in the page. A test tagged
//   @live loads the real media host instead.
// - `pageTable()` is every page in the built sitemap, in both themes.
// - `watchCsp()` and `axeViolations()` are the per-page checks; the accessibility check waits for
//   the art near the screen to be drawn first (`artSettled()`), so it reads the finished page.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { test as base, expect, type Locator, type Page, type Route } from "@playwright/test";
import sharp from "sharp";
import { siteConfig } from "../../src/site.config";
import { tagProblem } from "@markurtz/testing/tags";

export { expect };

/** A port from the environment, or its default, so two runs on one machine can keep apart. */
const portFrom = (name: string, fallback: number): number => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65_535)
    throw new Error(`${name} must be a port number, not ${process.env[name]}`);
  return value;
};

/** The built site's preview server port (playwright.config.ts starts it): WEB_PREVIEW_PORT. */
export const PREVIEW_PORT = portFrom("WEB_PREVIEW_PORT", 4173);

/** The dev server's port, for the one test that opens it (devServer()): WEB_DEV_PORT. */
export const DEV_PORT = portFrom("WEB_DEV_PORT", 4322);

/** How long the dev server may take to answer. */
const DEV_START_MS = 90_000;

/**
 * Starts the dev server (mise run serve) for the tests that need it, and waits until it answers.
 * One already answering on DEV_PORT is used as it is, and left running.
 *
 * @returns Stops the server, if this started it.
 */
export const devServer = async (): Promise<() => void> => {
  const url = `http://127.0.0.1:${DEV_PORT}/`;
  const answers = async (): Promise<boolean> => {
    try {
      return (await fetch(url)).status < 500;
    } catch {
      return false;
    }
  };
  if (await answers()) return () => undefined;
  // --ignore-lock keeps it in the foreground, where it can be stopped: under an AI agent,
  // astro dev otherwise starts in the background and returns at once.
  const server = spawn(
    "pnpm",
    ["exec", "astro", "dev", "--ignore-lock", "--host", "127.0.0.1", "--port", String(DEV_PORT)],
    { stdio: "ignore" },
  );
  const stop = (): void => {
    server.kill();
  };
  const until = Date.now() + DEV_START_MS;
  /* oxlint-disable no-await-in-loop -- one check at a time until it answers */
  while (!(await answers())) {
    if (server.exitCode !== null || Date.now() > until) {
      stop();
      throw new Error(`The dev server didn't answer on ${url} within ${DEV_START_MS / 1000} s`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  /* oxlint-enable no-await-in-loop */
  return stop;
};

/** The themes every page is checked in. */
export const THEMES = ["light", "dark"] as const;

/** How light a CSS color is, from 0 (black) to 1 (white), by its average channel. */
export const lightness = (color: string): number => {
  const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return (r + g + b) / 3 / 255;
};

/** Below this a background reads as dark, above it as light. */
export const MIDDLE = 0.5;

/** How light the page's background is. */
export const pageLight = async (page: Page): Promise<number> =>
  lightness(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));

/** How light an element's words are. */
export const inkLight = async (words: Locator): Promise<number> =>
  lightness(await words.evaluate((el) => getComputedStyle(el).color));

/** axe's WCAG 2.2 AA rule tags. */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Hosts answered from local images instead of the network. */
const IMAGE_HOSTS = new Set([new URL(siteConfig.media).host, "i.ytimg.com"]);

/** Hosts a page may reach without the test failing (YouTube's player loads only when clicked). */
const LOCAL = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

/** The kinds of picture a fixture stands in for. */
type ImageKind = "webp" | "jpg";

let images: Promise<Record<ImageKind, Buffer>> | undefined;
/** One small image of each kind the media host serves. */
export const fixtureImages = (): Promise<Record<ImageKind, Buffer>> =>
  (images ??= (async () => {
    const picture = sharp({
      create: { width: 480, height: 320, channels: 3, background: "#2c7a78" },
    });
    return {
      webp: await picture.clone().webp().toBuffer(),
      jpg: await picture.clone().jpeg().toBuffer(),
    };
  })());

const TYPES: Record<ImageKind, string> = { webp: "image/webp", jpg: "image/jpeg" };

/** Answers an image request from the fixtures, or with a 404 for anything else. */
const answer = async (route: Route): Promise<void> => {
  const ext = /\.(webp|jpe?g)(\?|$)/.exec(route.request().url())?.[1]?.replace("jpeg", "jpg") as
    | ImageKind
    | undefined;
  if (!ext) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({
    status: 200,
    contentType: TYPES[ext],
    body: (await fixtureImages())[ext],
  });
};

/**
 * Routes a page's requests: local addresses pass, the image hosts get fixtures (or, with `live`,
 * the network), and any other outside request is stopped and returned for the test to fail on.
 * `data:` and `blob:` addresses never leave the page (WebKit routes blob ones too; their URL has no
 * host), so they pass.
 */
export const offlineMedia = async (page: Page, live = false): Promise<string[]> => {
  const outside: string[] = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "data:" || url.protocol === "blob:" || LOCAL.test(url.host))
      return route.continue();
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

/** How far past the window the art runtime sets up a picture (its lazy observer's margin). */
const ART_MARGIN = 300;

/**
 * Waits until every art host on or near the screen has its drawing, as the art runtime sets them
 * up after the page loads. With reduced motion no art script loads, so there is nothing to wait for.
 */
export const artSettled = async (page: Page): Promise<void> => {
  await page.waitForLoadState("networkidle");
  await page.waitForFunction((margin) => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
    const near = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.bottom > -margin && r.top < innerHeight + margin;
    };
    return [...document.querySelectorAll("[data-page-art]")]
      .filter(near)
      .every((host) => host.querySelector(":scope > svg"));
  }, ART_MARGIN);
};

/** The page's axe violations at WCAG 2.2 AA, one line each, once its art is drawn. */
export const axeViolations = async (page: Page): Promise<string[]> => {
  await artSettled(page);
  return (await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()).violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
};

/** Every page the built sitemap lists, by path under the base (`""` is home). */
export const sitemapPages = (dir = "dist"): string[] =>
  [...readFileSync(`${dir}/sitemap.xml`, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) =>
    new URL(m[1] as string).pathname.replace(/^\//, ""),
  );

/** Every sitemap page in both themes. */
export const pageTable = (dir = "dist"): [string, (typeof THEMES)[number]][] =>
  sitemapPages(dir).flatMap((path) =>
    THEMES.map((theme) => [path, theme] as [string, (typeof THEMES)[number]]),
  );

/**
 * The one uncaught error Chromium raises by itself, with no page script involved: when it cancels a
 * cross-document view transition (at times when leaving the 404 page, whose response is a 404), it
 * reports the transition's rejected promise on the new page. The page still loads and works; only
 * the fade is skipped.
 */
const BROWSER_OWN =
  /^Transition was aborted because of invalid state\. ViewTransition opt-in disabled$/;

/**
 * The browser tests' `test`: tags checked, media answered offline, outside requests caught, and
 * any uncaught error in the page fails the test.
 */
export const test = base.extend<{ outside: string[]; pageErrors: string[] }>({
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
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => {
        if (!BROWSER_OWN.test(e.message)) errors.push(e.message);
      });
      await use(errors);
      expect(errors, "uncaught errors in the page").toEqual([]);
    },
    { auto: true },
  ],
});
