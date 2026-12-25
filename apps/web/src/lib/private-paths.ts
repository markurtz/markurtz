// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The pages that are not public, by address, in the one place every rule about them reads: which
 * pages have no search, which get the strict policy and send no referrer, and which stay out of
 * the sitemap. The browser's search script reads this module too, so it imports nothing.
 *
 * @module
 */

/**
 * The private pages: the client portal and shared links. They have no search, `_headers` gives
 * each of these folders the strict policy in place of the public one, and they send no referrer.
 */
export const PRIVATE_PATHS = ["studio/clients/", "s/"] as const;

/**
 * The pages a private link lands on that keep the site's search: the page a dead share link opens.
 * They count no visits and send no referrer, like the private pages.
 */
export const QUIET_PATHS = ["link-expired/"] as const;

/** The embed pages: standalone pages for other sites' frames. */
export const EMBED_PATHS = ["embed/"] as const;

/** Whether a path under the site's root (`studio/clients/`) is in one of a list's folders. */
const within = (path: string, folders: readonly string[]): boolean =>
  folders.some((folder) => path.startsWith(folder));

/** Whether a page is private. */
export const isPrivate = (path: string): boolean => within(path, PRIVATE_PATHS);

/** Whether a page is one a private link lands on. */
export const isQuiet = (path: string): boolean => within(path, QUIET_PATHS);

/**
 * Whether a page is left out of the sitemap and of what search engines are given: a private or a
 * quiet page, or an embed.
 */
export const unlisted = (path: string): boolean =>
  isPrivate(path) || isQuiet(path) || within(path, EMBED_PATHS);
