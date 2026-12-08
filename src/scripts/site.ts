// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Progressive enhancement for every page. Each page reads and works without it; this adds the theme
 * button, search and filters from the query string, video on click, film previews on hover, the
 * photo viewer, copy buttons, the More menu and the contact form.
 *
 * @module
 */

import { initContact } from "./contact";
import { initJumps } from "./jumps";
import { initList } from "./list";
import { initMedia } from "./media";
import { initMore } from "./more";
import { initSubnav } from "./subnav";
import { initHeader, initTheme } from "./theme";
import { initViewer } from "./viewer";

/** Runs every enhancement once the page has loaded its HTML. */
export const initSite = (): void => {
  initTheme();
  initHeader();
  initList();
  initMedia();
  initViewer();
  initContact();
  initMore();
  initJumps();
  initSubnav();
};
