// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the site search covers, by address. A photo is found through its album, so its own page
 * stays out; so do the client portal, shared links, embeds and every page kept out of search
 * engines. Each page found carries its section, which the pop-up groups results by. The browser's
 * search script reads this module too, so it imports nothing.
 *
 * @module
 */

/** The sections results are grouped by, in order: the site's three, posts, then the rest. */
export const SEARCH_GROUPS = ["professional", "lab", "studio", "blog", "site"] as const;
/** One section of results. */
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

/** The client portal (today's address and Studio's) and shared links: no search at all. */
const PRIVATE_PAGE = /^studio\/clients\/|^s\//;
/** A photo's or film's own page. */
const PHOTO_PAGE = /^studio\/albums\/[^/]+\/(?:\d+|film)\/$/;

/**
 * Whether a page shows the search button: every page but the private ones.
 *
 * @param path The page's path inside the site, such as `lab/recipes/`.
 */
export const hasSearch = (path: string): boolean => !PRIVATE_PAGE.test(path);

/**
 * Whether search covers a page.
 *
 * @param path The page's path inside the site.
 * @param noindex Whether the page is kept out of search engines.
 */
export const searchable = (path: string, noindex = false): boolean =>
  !noindex &&
  path !== "" &&
  hasSearch(path) &&
  !PHOTO_PAGE.test(path) &&
  !path.startsWith("embed/");

/** The section a page's results sit under. */
export const searchGroup = (path: string): SearchGroup => {
  const top = path.split("/")[0] as SearchGroup;
  return SEARCH_GROUPS.includes(top) ? top : "site";
};

/** The attribute that holds words a page is found by without showing them, such as its tags. */
const WORDS_ATTR = "data-search-words";

/**
 * Attributes for a page's main element that let search find it by words it doesn't show, such as
 * a project's tags: Pagefind indexes the attribute's value as part of the page.
 *
 * @param words The words, such as a project's tags; none adds nothing.
 */
export const searchWords = (words: readonly string[]): Record<string, string> => {
  const text = words
    .map((w) => w.trim())
    .filter(Boolean)
    .join(", ");
  return text ? { "data-pagefind-index-attrs": WORDS_ATTR, [WORDS_ATTR]: text } : {};
};
