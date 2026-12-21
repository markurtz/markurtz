// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tab band's switch in place: a click on a section's tab brings in that page with Astro's page
 * transitions instead of a reload. The site header and footer stay; the header's current marks
 * follow the new page, the page-top drawing changes with it, and the tab that was clicked keeps the
 * focus. Without script, or with a key held for a new tab or window, each tab is a plain link.
 *
 * @module
 */

import { navigate } from "astro:transitions/client";
import { $, $$, closest, ownClick } from "./dom";

/** A tab in a tab band. */
const TAB = "[data-tabs] a";

/** The parts of the page that stay through a switch: the site header and footer. */
const KEPT = "[data-astro-transition-persist]";

/**
 * The links the page wrote into a kept part, in order: not the search's results, which the script
 * adds to the header's search box and the incoming page doesn't have.
 */
const KEPT_LINKS = "a[href]:not(.search-hit)";

/** The footer's license line, which names what its page holds. */
const LINE = "[data-licenses]";

/** The name Astro keeps a part by. */
const keptName = (el: Element): string | null => el.getAttribute("data-astro-transition-persist");

/** How the page changes: Astro's router, or a stand-in in tests. */
export type Go = (href: string, options: { sourceElement: Element }) => Promise<void>;

/**
 * Makes the header and footer, which stay on the page, link and mark as the incoming page's do.
 * Their links are relative to the page, so a tab one folder deeper or shallower needs each link
 * written again, or every one would lead a folder off; the current marks follow too, and the
 * footer's license line becomes the incoming page's.
 *
 * @param next The incoming page.
 */
export const markHeader = (next: Document): void => {
  const twins = $$(KEPT, next);
  for (const kept of $$(KEPT)) {
    const twin = twins.find((el) => keptName(el) === keptName(kept));
    const line = $(LINE, kept)?.parentElement;
    const freshLine = twin && $(LINE, twin)?.parentElement;
    if (line && freshLine)
      line.replaceChildren(...[...freshLine.childNodes].map((n) => n.cloneNode(true)));
    const fresh = twin ? $$(KEPT_LINKS, twin) : [];
    $$<HTMLAnchorElement>(KEPT_LINKS, kept).forEach((a, i) => {
      const other = fresh[i];
      const href = other?.getAttribute("href");
      if (href) a.setAttribute("href", href);
      const current = other?.getAttribute("aria-current");
      if (current) a.setAttribute("aria-current", current);
      else a.removeAttribute("aria-current");
    });
  }
};

/**
 * Carries the page's own marks on the root element (the theme picked, live art, saved galleries)
 * over to the incoming page, whose head scripts never run.
 *
 * @param next The incoming page.
 */
export const keepRootMarks = (next: Document): void => {
  const root = next.documentElement;
  for (const { name, value } of document.documentElement.attributes)
    if (name.startsWith("data-") && !root.hasAttribute(name)) root.setAttribute(name, value);
};

/**
 * Wires the tab bands on this page and every page they bring in.
 *
 * @param go How the page changes.
 * @param pageInit What each incoming page needs set up, as on a first load.
 */
export const initTabs = (go: Go, pageInit: () => void): void => {
  let fromTab = false;
  document.addEventListener("click", (e) => {
    const tab = closest<HTMLAnchorElement>(e, TAB);
    if (!tab || ownClick(e) || e.defaultPrevented) return;
    e.preventDefault();
    if (tab.getAttribute("aria-current") === "page") return;
    fromTab = document.activeElement === tab;
    void go(tab.href, { sourceElement: tab });
  });
  document.addEventListener("astro:before-swap", (e) => {
    const next = (e as Event & { newDocument: Document }).newDocument;
    keepRootMarks(next);
    markHeader(next);
  });
  document.addEventListener("astro:after-swap", () => {
    pageInit();
    if (fromTab) $(`${TAB}[aria-current="page"]`)?.focus();
    fromTab = false;
  });
};

/**
 * Starts the switch with Astro's router.
 *
 * @param pageInit What each incoming page needs set up.
 */
export const startTabs = (pageInit: () => void): void => initTabs(navigate, pageInit);
