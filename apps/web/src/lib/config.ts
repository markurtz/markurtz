// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The few values that change between markurtz.com, dev.markurtz.com and local builds. Each
 * comes from the environment at build time, with a default that builds the site for local
 * preview.
 *
 * @module
 */

import { siteConfig } from "../site.config";

/** Reads one build-time variable; Vite and Astro put them on import.meta.env. */
const env = (name: string): string | undefined => {
  const value =
    (import.meta.env as Record<string, string | undefined>)[name] ??
    /* v8 ignore next -- Vitest's import.meta.env is process.env; Astro's holds only PUBLIC_ names */
    process.env[name];
  return value && value.trim() ? value.trim() : undefined;
};

/** Adds a trailing slash, so relative URLs resolve inside the folder. */
const folder = (value: string): string => (value.endsWith("/") ? value : `${value}/`);

/**
 * The site's public address, with its sub-path: `siteConfig.url`, or SITE_URL for one build. Only
 * canonical, preview, feed and README addresses use it; links inside the site are relative, so a
 * local build works anywhere.
 */
export const SITE_URL: string = folder(env("SITE_URL") ?? siteConfig.url);

/**
 * Where photos and films are served from (the Cloudflare R2 bucket's public address). It is public,
 * so every build, tests included, loads the real photos from `siteConfig.media`; the deploy can
 * override it with the MEDIA_BASE repository variable, and PUBLIC_MEDIA_BASE does the same locally.
 */
export const MEDIA_BASE: string = folder(env("PUBLIC_MEDIA_BASE") || siteConfig.media);

/** A Cloudflare Web Analytics site token: 32 hex digits. It ships in the page, so it isn't a secret. */
const ANALYTICS_TOKEN_FORMAT = /^[0-9a-f]{32}$/;

/**
 * Whether this build is a preview (WEB_PREVIEW=1, as dev.markurtz.com is built). Its pages carry
 * noindex and its sitemap is empty, so search engines keep to the release.
 */
export const PREVIEW_BUILD: boolean = process.env["WEB_PREVIEW"] === "1";

/**
 * Whether this is Astro's dev server (`mise run serve`). Vite serves styles there as inline style
 * elements, which the page's CSP blocks, so the dev server's pages carry no CSP. Builds, tests
 * included, always do.
 */
export const DEV_SERVER: boolean = (import.meta.env as { MODE?: string }).MODE === "development";

/** Whether this is a production build of the release (not the dev server or a preview). */
const productionRoot = (): boolean =>
  !PREVIEW_BUILD && Boolean((import.meta.env as { PROD?: boolean }).PROD);

/**
 * Whether this is the deploy build: production, at the site root, with FETCH_METRICS=1 as the
 * deploy sets it. Only this build reads the media host, to check every real photo and film is
 * there and to crop their link previews, and it fails on any that's missing. Every other build
 * stays offline and previews them with the placeholder.
 */
export const DEPLOY_BUILD: boolean = productionRoot() && env("FETCH_METRICS") === "1";

/**
 * Whether the build checks that every real file the records name is on the media host, and fails
 * if one isn't: the deploy build always does, and CI's build does with MEDIA_CHECK=1, so a pull
 * request that names a file not uploaded yet fails before it merges. It previews nothing from the
 * host, so its pages are the same as any other build's.
 */
export const MEDIA_CHECK: boolean = DEPLOY_BUILD || env("MEDIA_CHECK") === "1";

/**
 * The Cloudflare Web Analytics token for page counts, or empty. The beacon loads only in
 * the production build: a token is set (the deploy passes the CF_ANALYTICS_TOKEN repository
 * variable), the build is the release's rather than a preview, and it isn't the dev server.
 */
export const ANALYTICS_TOKEN: string = (() => {
  const token = env("PUBLIC_CF_ANALYTICS_TOKEN") ?? "";
  if (token && !ANALYTICS_TOKEN_FORMAT.test(token))
    throw new Error(
      "PUBLIC_CF_ANALYTICS_TOKEN is not a Cloudflare Web Analytics token (32 hex digits)",
    );
  return token && productionRoot() ? token : "";
})();

/** The site's owner, as photos name their creator: a photo by him links to About. */
export { OWNER } from "@markurtz/media-contract/files";

/** Cloudflare's beacon script, and where it reports page views. */
export const ANALYTICS_SCRIPT = "https://static.cloudflareinsights.com/beacon.min.js";
export const ANALYTICS_REPORT = "https://cloudflareinsights.com";

/** An absolute address on the site, for canonicals, previews and feeds. */
export const absolute = (path = ""): string => new URL(path.replace(/^\//, ""), SITE_URL).href;

/** The site's origin and sub-path as the mock wrote `site.origin`, without the trailing slash. */
export const ORIGIN: string = SITE_URL.replace(/\/$/, "");

/** The public site report form on GitHub. */
export const ISSUE_FORM = "https://github.com/markurtz/markurtz/issues/new?template=bug_report.yml";
