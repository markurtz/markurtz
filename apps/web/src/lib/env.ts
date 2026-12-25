// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * How the site reads its environment, and the two values its content needs from it: the media
 * host and whether this is the dev server. It imports nothing of the site but its settings, so
 * the content can use it where it is read outside Astro (the README's blocks, the Site manager).
 * Every other value is in `config.ts`.
 *
 * @module
 */

import { siteConfig } from "../site.config.ts";

declare global {
  /** Vite's own where its types are loaded, and empty where they aren't (the repo's tools). */
  // eslint-disable-next-line typescript/no-empty-object-type -- merges with Vite's interface
  interface ImportMetaEnv {}
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

/** What Vite and Astro put on `import.meta.env`; code run outside them has none. */
const meta = (): Record<string, unknown> =>
  (import.meta.env as Record<string, unknown> | undefined) ?? {};

/**
 * Reads one build-time variable: from `import.meta.env`, where Astro puts a `.env` file's PUBLIC_
 * names, else from the process (where CI and the deploy set theirs). Blank is unset.
 */
export const env = (name: string): string | undefined => {
  const held = meta()[name];
  /* v8 ignore next -- Vitest's import.meta.env is process.env; Astro's holds only PUBLIC_ names */
  const value = typeof held === "string" ? held : process.env[name];
  return value?.trim() || undefined;
};

/** Adds a trailing slash, so relative URLs resolve inside the folder. */
export const folder = (value: string): string => (value.endsWith("/") ? value : `${value}/`);

/**
 * Where photos and films are served from (the Cloudflare R2 bucket's public address). It is public,
 * so every build, tests included, loads the real photos from `siteConfig.media`; the deploy can
 * override it with the MEDIA_BASE repository variable, and PUBLIC_MEDIA_BASE does the same locally.
 */
export const MEDIA_BASE: string = folder(env("PUBLIC_MEDIA_BASE") ?? siteConfig.media);

/**
 * Whether this is Astro's dev server (`mise run serve`). It shows drafts, holds a content problem
 * for the page it costs instead of stopping, and sends no CSP (Vite serves styles there as inline
 * style elements, which the page's CSP blocks). Builds, the tests' included, and code run outside
 * Astro are not it.
 */
export const DEV_SERVER: boolean = meta()["MODE"] === "development";
