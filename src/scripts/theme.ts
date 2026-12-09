// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The theme button (System, Light, Dark) and the header's border once the page scrolls. The saved
 * theme is applied before first paint by the inline script in the head (see src/layouts/Base.astro).
 *
 * @module
 */

import { $ } from "./dom";

const ORDER = ["system", "light", "dark"] as const;
type Mode = (typeof ORDER)[number];

const label = (mode: Mode): string =>
  `Theme: ${mode[0]?.toUpperCase()}${mode.slice(1)}. Switch theme`;

/** Wires the theme button. */
export const initTheme = (): void => {
  const button = $("[data-theme-toggle]");
  if (!button) return;
  const root = document.documentElement;
  let current: Mode =
    root.dataset["theme"] === "light" || root.dataset["theme"] === "dark"
      ? root.dataset["theme"]
      : "system";
  const sync = (): void => {
    button.dataset["mode"] = current;
    button.setAttribute("aria-label", label(current));
    button.title = label(current).split(".")[0] ?? "";
  };
  sync();
  button.addEventListener("click", () => {
    current = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length] ?? "system";
    if (current === "system") delete root.dataset["theme"];
    else root.dataset["theme"] = current;
    try {
      localStorage.setItem("theme", current);
    } catch {
      /* Storage can be blocked; the choice lasts for this page. */
    }
    sync();
  });
};

/** Gives the header a border once the page scrolls. */
export const initHeader = (): void => {
  const head = $(".site-head");
  if (!head) return;
  const onScroll = (): void => {
    head.classList.toggle("is-scrolled", scrollY > 8);
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
};
