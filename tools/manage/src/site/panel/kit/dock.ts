// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's three widths, docked at the window's right edge with the site narrowing beside it:
 *
 * - Panel: about a third of the window, the site beside it.
 * - Wide: about two thirds, the site still showing.
 * - Full: the whole window.
 *
 * Every screen works at all three. Wider sizes add columns, tables, side-by-side fields and a side
 * drawer; they never add what the Panel size lacks. The width is kept between launches.
 *
 * While the panel is open, the page's root element is narrowed by the panel's width
 * (`--manage-dock`). The integration turns the site's width rules into container queries on that
 * root in the Site manager's dev server, so the site lays itself out for the room it has, as a
 * visitor's window that wide would see it.
 *
 * @module
 */

import { createContext, useContext, useEffect } from "react";

/** The panel's widths, narrowest first. */
export const DOCKS = ["panel", "wide", "full"] as const;

/** One of the panel's widths. */
export type Dock = (typeof DOCKS)[number];

/** The narrowest the panel goes at its Panel width, in pixels. */
export const MIN_PANEL = 360;

/** The least room the site keeps beside the panel at Wide, in pixels. */
export const MIN_SITE = 320;

/** The panel's width in pixels at a dock width, in a window this wide. */
export const dockWidth = (dock: Dock, view: number): number => {
  if (dock === "full") return view;
  const want =
    dock === "panel" ? Math.max(MIN_PANEL, Math.round(view / 3)) : Math.round((view * 2) / 3);
  // A window too narrow for the site beside it gives the panel all of it.
  return want > view - MIN_SITE ? view : want;
};

/** The next width, as the width button steps through them: Panel, Wide, Full, Panel. */
export const nextDock = (dock: Dock): Dock =>
  DOCKS[(DOCKS.indexOf(dock) + 1) % DOCKS.length] as Dock;

const DOCK_KEY = "manage:dock";

/** The width the panel had last, Panel at first. */
export const readDock = (store: Storage = localStorage): Dock => {
  try {
    const kept: unknown = JSON.parse(store.getItem(DOCK_KEY) ?? "null");
    return DOCKS.find((d) => d === kept) ?? "panel";
  } catch {
    return "panel";
  }
};

export const keepDock = (dock: Dock, store: Storage = localStorage): void =>
  store.setItem(DOCK_KEY, JSON.stringify(dock));

/** The class the page's root takes while the panel is docked, and the panel's width on it. */
export const DOCKED = "manage-docked";
export const DOCK_VAR = "--manage-dock";

/**
 * Where Astro's toolbar sits while the panel is docked: in the middle of the site's room, clear of
 * the panel's foot, and gone at Full, where the panel's own Close and ⌥E close it.
 */
export const toolbarCss = (dock: Dock): string =>
  dock === "full"
    ? "#dev-toolbar-root { display: none !important; }"
    : `#dev-toolbar-root {
  right: auto !important;
  left: calc((100vw - var(${DOCK_VAR}, 0px)) / 2) !important;
  transform: translateX(-50%) !important;
}`;

const TOOLBAR_STYLE = "manage-dock-toolbar";

/** Astro's toolbar's own shadow root, where its bar is placed. */
const toolbarRoot = (doc: Document): ShadowRoot | null | undefined =>
  doc.querySelector("astro-dev-toolbar")?.shadowRoot;

/** Gives the panel's width up on the page's root, and places Astro's toolbar beside it. */
const dockSite = (doc: Document, dock: Dock, width: number): void => {
  const root = doc.documentElement;
  root.classList.add(DOCKED);
  root.dataset["manageDock"] = dock;
  root.style.setProperty(DOCK_VAR, `${width}px`);
  const bar = toolbarRoot(doc);
  if (!bar) return;
  let style = bar.getElementById(TOOLBAR_STYLE);
  if (!style) {
    style = doc.createElement("style");
    style.id = TOOLBAR_STYLE;
    bar.append(style);
  }
  style.textContent = toolbarCss(dock);
};

/** Gives the site its whole window back. */
const undockSite = (doc: Document): void => {
  const root = doc.documentElement;
  root.classList.remove(DOCKED);
  delete root.dataset["manageDock"];
  root.style.removeProperty(DOCK_VAR);
  toolbarRoot(doc)?.getElementById(TOOLBAR_STYLE)?.remove();
};

/**
 * Narrows the site to the room beside the panel while the panel is drawn: its root element gives
 * up the panel's width on the right, at Full the site keeps still under it, and Astro's toolbar
 * moves into the site's room.
 */
export const useDockedSite = (dock: Dock, width: number, doc: Document = document): void => {
  useEffect(() => dockSite(doc, dock, width), [doc, dock, width]);
  useEffect(() => () => undockSite(doc), [doc]);
};

/** The width the panel is shown at, for the screens that lay out differently at each. */
export const DockContext = createContext<Dock>("panel");

/** The panel's width now: Panel, Wide or Full. */
export const useDock = (): Dock => useContext(DockContext);
