// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Progressive enhancement for every page. Each page reads and works without it; this adds the theme
 * button, search and filters from the query string, video on click, film previews on hover, the
 * photo viewer, copy buttons, the More menu, the Share menu, the Download list, the parts of one
 * thing as tabs, the header's page lists, Toolkit's "From my toolkit" view, photos fading in over
 * their previews, a top's cover slideshow, a page's photo grids and its info panels; on a tabbed
 * section's page, the tab band's switch in place.
 *
 * @module
 */

import { initDetailTabs } from "./detail-tabs";
import { $ } from "./dom";
import { initJumps } from "./jumps";
import { initList } from "./list";
import { initHoverplay, initMedia } from "./media";
import { initMenu } from "./menu";
import { initMore } from "./more";
import { initPics } from "./pic";
import { initSearch } from "./search";
import { initAbout } from "./about";
import { initPageGrids } from "./page-grid";
import { initSlides } from "./slides";
import { initHeader, initTheme } from "./theme";
import { initToolkit } from "./toolkit";
import { initViewer, markPictures } from "./viewer";

/** What stops the page's slideshows and its grids' watch, run before the next page is set up. */
let stops: (() => void)[] = [];

/**
 * The enhancements inside the page, which a page brought in by a tab band needs again: its list,
 * its jump row, its photos and film previews, its cover slideshow and photo grids, its info
 * panels, its pictures that open in the viewer, its Share menu and Download list, its parts as
 * tabs and Toolkit's marked gear. Each wires only what the page holds, and
 * a page comes in with new parts, so none is wired twice. The header, footer and the listeners on
 * the document stay, and are set up once by initSite.
 */
export const initPage = (): void => {
  for (const stop of stops) stop();
  initList();
  initJumps();
  initPics();
  initHoverplay();
  stops = [...initSlides(), initPageGrids()];
  initAbout();
  markPictures();
  // The Share menu is only on single-thing pages, so it loads there; until then it stays hidden.
  if ($("[data-share]"))
    void import("./share").then(({ initShare }) => initShare()).catch(() => undefined);
  // The Download button is only on pages with files; without the script its list still opens.
  if ($("[data-download]"))
    void import("./download").then(({ initDownloads }) => initDownloads()).catch(() => undefined);
  initDetailTabs();
  initToolkit();
};

/** Runs every enhancement once the page has loaded its HTML. */
export const initSite = (): void => {
  initTheme();
  initHeader();
  initMenu();
  initMedia();
  initViewer();
  initMore();
  initSearch();
  initPage();
};
