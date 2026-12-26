// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The parts of one thing as tabs (DetailTabs.astro): one part shows at a time, the address keeps
 * the part's id so a link opens it, and the arrow keys, Home and End move between the tabs.
 *
 * @module
 */

import { $$, hashTarget, ownClick } from "./dom";

/** Where focus goes from the tab at `at` of `n` for a key, or undefined for another key. */
export const tabFor = (key: string, at: number, n: number): number | undefined =>
  ({
    ArrowRight: (at + 1) % n,
    ArrowLeft: (at - 1 + n) % n,
    Home: 0,
    End: n - 1,
  })[key];

/** The panel a tab shows. */
const panelOf = (tab: HTMLElement): HTMLElement | null =>
  document.getElementById(tab.getAttribute("aria-controls") ?? "");

/** Wires one set of tabs. */
const initSet = (set: HTMLElement): void => {
  const tabs = $$<HTMLAnchorElement>("[data-tab]", set);
  tabs[0]?.closest("ul")?.setAttribute("role", "tablist");
  const show = (pick: HTMLElement, focus = false): void => {
    for (const tab of tabs) {
      const on = tab === pick;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      const panel = panelOf(tab);
      if (panel) panel.hidden = !on;
    }
    if (focus) pick.focus();
  };
  /** Shows a tab the visitor chose, and names it in the address so a reload or a link opens it. */
  const choose = (pick: HTMLElement, focus = false): void => {
    show(pick, focus);
    history.replaceState(history.state, "", `#${pick.getAttribute("aria-controls") ?? ""}`);
  };
  for (const tab of tabs) {
    tab.setAttribute("role", "tab");
    tab.parentElement?.setAttribute("role", "presentation");
    const panel = panelOf(tab);
    panel?.setAttribute("role", "tabpanel");
    panel?.setAttribute("aria-labelledby", tab.id);
    tab.addEventListener("click", (e) => {
      // A new tab or window is the browser's to open.
      if (ownClick(e)) return;
      e.preventDefault();
      choose(tab);
    });
    tab.addEventListener("keydown", (e) => {
      const to = tabFor(e.key, tabs.indexOf(tab), tabs.length);
      if (to === undefined) return;
      e.preventDefault();
      // tabFor stays inside the list.
      choose(tabs[to] as HTMLElement, true);
    });
  }
  // The address names a part, or something in one (the map's place list, from its skip link).
  const asked = (): HTMLAnchorElement | undefined => {
    const target = hashTarget();
    return tabs.find((tab) => target !== null && (panelOf(tab)?.contains(target) ?? false));
  };
  const first = asked() ?? tabs[0];
  if (first) show(first);
  // A link on the page into a part that is hidden shows that part, so the link lands somewhere.
  const onHash = (): void => {
    // A set a tab swap took off the page stops listening.
    if (!set.isConnected) return removeEventListener("hashchange", onHash);
    const tab = asked();
    if (!tab || tab.getAttribute("aria-selected") === "true") return;
    show(tab);
    hashTarget()?.scrollIntoView();
  };
  addEventListener("hashchange", onHash);
};

/** Wires every set of tabs on the page. */
export const initDetailTabs = (root: ParentNode = document): void => {
  for (const set of $$("[data-detail-tabs]", root)) initSet(set);
};
