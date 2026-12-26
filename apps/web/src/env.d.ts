// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** The page's link helpers, set by the page and read by every component it renders. */
    ctx: import("./lib/html").PageContext;
    /** How many logo tiles the page has drawn, so each one's mask gets an id of its own. */
    logoTiles?: number;
    /** How many maps the page has drawn, so each one's shapes get ids of their own. */
    maps?: number;
    /** How many Share menus the page has, so each menu gets an id of its own. */
    shareIds?: number;
    /** On the dev server, the content problem that costs this page, which its problem page shows. */
    contentProblem?: Error;
  }
}
