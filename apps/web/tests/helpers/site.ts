// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The built site, for integration tests (`builtSite()`): built once per run by
// tests/helpers/build-site.ts, then read and parsed once per test file (tests that read it run in
// the jsdom environment, for its DOMParser). The media host is a closed
// local port, so a build that asked the network for anything would fail.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The site's builds, by the variables that make them: the release, and the dev site's preview. */
export const TARGETS = { launch: {}, dev: { WEB_PREVIEW: "1" } } as const;
export type Target = keyof typeof TARGETS;

/** The site's folder, apps/web/, wherever a test runs from (the Worker's run from the root). */
export const WEB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Where the integration builds go (ignored, with the rest of node_modules). */
export const BUILD_ROOT = join(WEB_DIR, "node_modules/.cache/site-int");

/** The media host the builds are given: a closed port, so any fetch would fail the build. */
export const OFFLINE_MEDIA = "http://127.0.0.1:9/";

/** A built page: its path under the base, its HTML and its parsed document. */
export interface BuiltPage {
  path: string;
  html: string;
  doc: Document;
}

/** One build, read from disk. */
export interface BuiltSite {
  /** The folder the build is in. */
  dir: string;
  /** The base path the build was made for. */
  base: string;
  /** Every HTML page, by path under the base (`about/`, `404.html`). */
  pages: ReadonlyMap<string, BuiltPage>;
  /** Every file, by path under the base. */
  files: readonly string[];
  /** A built file's text. */
  text: (path: string) => string;
  /** Whether a path under the base is a built file (or a folder with an index.html). */
  has: (path: string) => boolean;
}

/** Every file under a folder, by its path inside it, with forward slashes. */
const walk = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => statSync(join(dir, f)).isFile())
    .map((f) => f.split(sep).join("/"))
    .toSorted();

/** A page's path under the base, from its file: `about/index.html` → `about/`. */
export const pagePath = (file: string): string => file.replace(/(^|\/)index\.html$/, "$1");

const cache = new Map<Target, BuiltSite>();

/**
 * A build, read once per test file.
 *
 * @throws If the build is missing (run the tests through `web:test --int`, which builds it).
 */
export const builtSite = (target: Target = "launch"): BuiltSite => {
  const hit = cache.get(target);
  if (hit) return hit;
  const dir = join(BUILD_ROOT, target);
  if (!existsSync(join(dir, "index.html")))
    throw new Error(
      `no ${target} build in ${dir}: the integration project's global setup makes it`,
    );
  const files = walk(dir);
  const pages = new Map<string, BuiltPage>();
  for (const file of files.filter((f) => f.endsWith(".html"))) {
    const html = readFileSync(join(dir, file), "utf8");
    pages.set(pagePath(file), {
      path: pagePath(file),
      html,
      doc: new DOMParser().parseFromString(html, "text/html"),
    });
  }
  const set = new Set(files);
  const site: BuiltSite = {
    dir,
    base: "/",
    pages,
    files,
    text: (path) => readFileSync(join(dir, path), "utf8"),
    has: (path) =>
      set.has(path) || set.has(`${path.replace(/\/?$/, "/")}index.html`.replace(/^\//, "")),
  };
  cache.set(target, site);
  return site;
};

/** A built file's path under the base, from an address in a page, or nothing if it is elsewhere. */
export const localPath = (site: BuiltSite, from: string, href: string): string | undefined => {
  const url = new URL(href, `http://site${site.base}${from}`);
  if (url.host !== "site" || !url.pathname.startsWith(site.base)) return undefined;
  return decodeURIComponent(url.pathname.slice(site.base.length));
};

/**
 * The pages a sitemap lists, by path under the base.
 *
 * @throws When an entry is on another site, or outside the base.
 */
export const sitemapPaths = (site: BuiltSite, origin: string): string[] => {
  const base = new URL(site.base, origin);
  return [...site.text("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => {
    const url = new URL(m[1] as string);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
      throw new Error(`the sitemap lists ${url.href}, which is not under ${base.href}`);
    return url.pathname.slice(base.pathname.length).replace(/([^/])$/, "$1/");
  });
};
