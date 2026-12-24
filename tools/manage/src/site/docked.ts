// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site beside the docked panel, in the Site manager's dev server only. The panel docks at the
 * window's right edge and the site narrows beside it (panel/kit/dock.ts sets `--manage-dock` on the
 * page's root). A narrowed root alone would keep the site laid out for the whole window, as its
 * width rules ask the window: so here, and nowhere else, the site's stylesheets ask the page's
 * root instead. Each `@media` rule that asks only about width becomes the same `@container` rule,
 * and `vw` becomes `cqw`, with the page's root the container. At full width the two read alike.
 *
 * Nothing of this reaches a build: the integration adds it to the dev server only.
 *
 * @module
 */

/** The panel's widths, narrowest first. */
export const DOCKS = ["panel", "wide", "full"] as const;

/** One of the panel's widths. */
export type Dock = (typeof DOCKS)[number];

/** The narrowest the panel goes at its Panel width, in pixels. */
export const MIN_PANEL = 360;

/** The least room the site keeps beside the panel at Wide, in pixels. */
export const MIN_SITE = 320;

/** Where the width the panel had last is kept (local storage), and whether it is open (session). */
export const DOCK_KEY = "manage:dock";
export const OPEN_KEY = "manage:open";

/** The panel's width in pixels at a dock width, in a window this wide. */
export const dockWidth = (dock: Dock, view: number): number => {
  if (dock === "full") return view;
  const want =
    dock === "panel" ? Math.max(MIN_PANEL, Math.round(view / 3)) : Math.round((view * 2) / 3);
  // A window too narrow for the site beside it gives the panel all of it.
  return want > view - MIN_SITE ? view : want;
};

/** A media query that asks only about width: `(min-width: 900px)`, `(width <= 600px)`, joined by `and`. */
const WIDTH_ONLY =
  /^\s*\(\s*(?:(?:min|max)-width\s*:\s*[\d.]+[a-z%]*|width\s*[<>]=?\s*[\d.]+[a-z%]*|[\d.]+[a-z%]*\s*[<>]=?\s*width(?:\s*[<>]=?\s*[\d.]+[a-z%]*)?)\s*\)(?:\s+and\s+\(\s*(?:(?:min|max)-width\s*:\s*[\d.]+[a-z%]*|width\s*[<>]=?\s*[\d.]+[a-z%]*)\s*\))*\s*$/i;

/**
 * A stylesheet whose width rules ask the page's root rather than the window: each `@media` that
 * asks only about width becomes `@container`, and each `vw` length becomes `cqw`. Any other media
 * query (print, hover, a color scheme, or width mixed with one) is left as it is.
 */
export const toContainer = (css: string): string =>
  css
    .replace(/@media\s+([^{;]+)\{/g, (whole, query: string) =>
      WIDTH_ONLY.test(query) ? `@container ${query.trim()} {` : whole,
    )
    .replace(/(?<![\w-])(\d*\.?\d+)vw\b/g, "$1cqw");

/**
 * The page's own rules while the Site manager runs: its root is the container the site's width
 * rules ask; docked, it gives up the panel's width on the right, and what it fixes to the window
 * (its bars, its menu, a toast) stays in the site's room, out from under the panel. A modal dialog
 * of the site's, such as the photo viewer, covers the whole window, panel and all, since the panel
 * can't be used while it is open. At Full the site keeps still under the panel.
 */
export const DOCKED_CSS = `html{container-type:inline-size}
html.manage-docked{margin-right:var(--manage-dock,0px)!important;transition:margin-right .18s ease}
html.manage-docked :is(.dock,.dock-sheet,.menu){right:var(--manage-dock,0px)}
html.manage-docked .menu{width:auto;max-width:calc(100vw - var(--manage-dock,0px))}
html.manage-docked .cg-toast{left:calc((100vw - var(--manage-dock,0px)) / 2)}
html[data-manage-dock="full"]{overflow:hidden}
@media (prefers-reduced-motion:reduce){html.manage-docked{transition:none}}`;

/**
 * Narrows the page's root for the panel before the site draws, when the panel was open (a save's
 * reload, the next page): as dockWidth works it out and as the panel itself sets it (kit/dock.ts),
 * so the site never draws the whole window wide for a moment and then narrows.
 */
const DOCK_EARLY = `try{if(JSON.parse(sessionStorage.getItem(${JSON.stringify(OPEN_KEY)}))===true){let k;try{k=JSON.parse(localStorage.getItem(${JSON.stringify(DOCK_KEY)})??"null")}catch{}const d=${JSON.stringify(DOCKS)}.includes(k)?k:"panel";const v=innerWidth;let w=d==="full"?v:d==="panel"?Math.max(${MIN_PANEL},Math.round(v/3)):Math.round(v*2/3);if(w>v-${MIN_SITE})w=v;const r=document.documentElement;r.classList.add("manage-docked");r.dataset.manageDock=d;r.style.setProperty("--manage-dock",w+"px")}}catch{}`;

/**
 * The script, first in the head, that puts the page's own rules in before the site draws, and
 * gives the panel its room at once when it was open.
 */
export const DOCKED_SCRIPT = `{const s=document.createElement("style");s.dataset.manage="docked";s.textContent=${JSON.stringify(DOCKED_CSS)};document.head.prepend(s);${DOCK_EARLY}}`;
