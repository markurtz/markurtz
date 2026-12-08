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
 * Where photos and films are served from. Empty means the site's own `media/` folder, linked
 * relative to each page; an absolute address (the R2 bucket) is used as is.
 */
export const MEDIA_BASE: string = env("PUBLIC_MEDIA_BASE")
  ? folder(env("PUBLIC_MEDIA_BASE") as string)
  : "";

/** The API's address, for the contact form and oEmbed discovery. Empty turns both off. */
export const API_URL: string = (env("PUBLIC_API_URL") ?? "").replace(/\/$/, "");

/** The Turnstile site key; when it is set, the contact form asks Turnstile before it sends. */
export const TURNSTILE_SITE_KEY: string = env("PUBLIC_TURNSTILE_SITE_KEY") ?? "";

/** An absolute address on the site, for canonicals, previews and feeds. */
export const absolute = (path = ""): string => new URL(path.replace(/^\//, ""), SITE_URL).href;

/** The site's origin and sub-path as the mock wrote `site.origin`, without the trailing slash. */
export const ORIGIN: string = SITE_URL.replace(/\/$/, "");
