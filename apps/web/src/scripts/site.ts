// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Progressive enhancement for every page. Each page reads and works without it; this adds the theme
 * button, search and filters from the query string, video on click, film previews on hover, the
 * photo viewer, copy buttons, the More menu, the Share menu, the header's page lists, Toolkit's cards and photos fading in over
 * their previews.
 *
 * @module
 */

import { initJumps } from "./jumps";
import { initList } from "./list";
import { initMedia } from "./media";
import { initMenu } from "./menu";
import { initMore } from "./more";
import { initPics } from "./pic";
import { initSearch } from "./search";
import { initShare } from "./share";
import { initTabs } from "./tabs";
import { initHeader, initTheme } from "./theme";
import { initToolkit } from "./toolkit";
import { initViewer } from "./viewer";

/** Runs every enhancement once the page has loaded its HTML. */
export const initSite = (): void => {
  initTheme();
  initHeader();
  initMenu();
  initList();
  initMedia();
  initViewer();
  initMore();
  initShare();
  initTabs();
  initJumps();
  initPics();
  initToolkit();
  initSearch();
};
