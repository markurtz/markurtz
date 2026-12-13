// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the site search covers, by address. A photo is found through its album, so its own page
 * stays out; so do the client portal, shared links, embeds and every page kept out of search
 * engines. Each page found carries its section, which the pop-up groups results by.
 *
 * @module
 */

import { cspKindOf } from "./layout";

/** The sections results are grouped by, in order. */
export const SEARCH_GROUPS = ["professional", "lab", "studio", "blog", "site"] as const;
/** One section of results. */
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

/** A photo's or film's own page. */
const PHOTO_PAGE = /^studio\/[^/]+\/(?:\d+|film)\/$/;

/**
 * Whether search covers a page.
 *
 * @param path The page's path inside the site.
 * @param noindex Whether the page is kept out of search engines.
 */
export const searchable = (path: string, noindex = false): boolean =>
  !noindex &&
  path !== "" &&
  cspKindOf(path) === "public" &&
  !PHOTO_PAGE.test(path) &&
  !path.startsWith("embed/");

/** The section a page's results sit under. */
export const searchGroup = (path: string): SearchGroup => {
  const top = path.split("/")[0] as SearchGroup;
  return SEARCH_GROUPS.includes(top) && top !== "site" ? top : "site";
};

/** Whether a page shows the search button: every page but the private ones. */
export const hasSearch = (path: string): boolean => cspKindOf(path) === "public";
