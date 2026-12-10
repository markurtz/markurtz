// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The few values that change between the GitHub Pages address, the domain and local builds
 * (N-098, N-127, N-137). Each comes from the environment at build time, with a default that builds
 * the site for local preview.
 *
 * @module
 */

/** Reads one build-time variable; Vite and Astro put them on import.meta.env. */
const env = (name: string): string | undefined => {
  const value =
    (import.meta.env as Record<string, string | undefined> | undefined)?.[name] ??
    process.env[name];
  return value && value.trim() ? value.trim() : undefined;
};

/** Adds a trailing slash, so relative URLs resolve inside the folder. */
const folder = (value: string): string => (value.endsWith("/") ? value : `${value}/`);

/** The GitHub Pages address, the public address until the domain is set (N-098). */
export const PAGES_URL = "https://markurtz.github.io/markurtz/";

/**
 * The site's public address, with its sub-path: the Pages address now, the domain later. Only
 * canonical, preview, feed and README addresses use it; links inside the site are relative, so a
 * local build works anywhere.
 */
export const SITE_URL: string = folder(env("SITE_URL") ?? PAGES_URL);

/**
 * Where photos and films are served from (the Cloudflare R2 bucket's public address), used as is.
 * The deploy sets it from the MEDIA_BASE repository variable; unset, only photos kept in
 * src/assets/photos and placeholders show.
 */
export const MEDIA_BASE: string = env("PUBLIC_MEDIA_BASE")
  ? folder(env("PUBLIC_MEDIA_BASE") as string)
  : "";

/** A Cloudflare Web Analytics site token: 32 hex digits. It ships in the page, so it isn't a secret. */
const ANALYTICS_TOKEN_FORMAT = /^[0-9a-f]{32}$/;

/**
 * The Cloudflare Web Analytics token for page counts (N-026), or empty. The beacon loads only in
 * the production build: a token is set (the deploy passes the CF_ANALYTICS_TOKEN repository
 * variable), the build is for the site root rather than /dev/ or a pull request's folder, and it
 * isn't the dev server.
 */
export const ANALYTICS_TOKEN: string = (() => {
  const token = env("PUBLIC_CF_ANALYTICS_TOKEN") ?? "";
  const root = (process.env["WEB_BASE_PATH"] || "/") === "/";
  const production = Boolean((import.meta.env as { PROD?: boolean } | undefined)?.PROD);
  if (token && !ANALYTICS_TOKEN_FORMAT.test(token))
    throw new Error(
      "PUBLIC_CF_ANALYTICS_TOKEN is not a Cloudflare Web Analytics token (32 hex digits)",
    );
  return token && root && production ? token : "";
})();

/** Cloudflare's beacon script, and where it reports page views. */
export const ANALYTICS_SCRIPT = "https://static.cloudflareinsights.com/beacon.min.js";
export const ANALYTICS_REPORT = "https://cloudflareinsights.com";

/** An absolute address on the site, for canonicals, previews and feeds. */
export const absolute = (path = ""): string => new URL(path.replace(/^\//, ""), SITE_URL).href;

/** The site's origin and sub-path as the mock wrote `site.origin`, without the trailing slash. */
export const ORIGIN: string = SITE_URL.replace(/\/$/, "");

/** The public site report form on GitHub. */
export const ISSUE_FORM = "https://github.com/markurtz/markurtz/issues/new?template=bug_report.yml";
