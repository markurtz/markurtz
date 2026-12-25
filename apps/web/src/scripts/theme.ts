// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The theme button (System, Light, Dark) and the header's border once the page scrolls. The saved
 * theme is applied before first paint by the inline script in the head (see src/layouts/Base.astro).
 *
 * @module
 */

import { $, everyPage } from "./dom";
import { uiText } from "./strings";

const ORDER = ["system", "light", "dark"] as const;
type Mode = (typeof ORDER)[number];

/** The mode's name, as the button says it. */
const named = (mode: Mode): string => uiText(`theme.mode.${mode}`);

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
    button.setAttribute("aria-label", uiText("theme.label", { mode: named(current) }));
    button.title = uiText("theme.title", { mode: named(current) });
  };
  sync();
  button.addEventListener("click", () => {
    current = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length] as Mode;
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

/** How far the page scrolls, in px, before the header takes its border. */
const SCROLLED_PX = 8;

/**
 * Gives the header a border once the page scrolls: a strip as tall as that, at the top of the
 * page, is watched, and the header has its border while the strip is out of view. The header stays
 * through a tab band's switch and the strip doesn't, so each page brought in gets the strip back.
 */
export const initHeader = (): void => {
  const head = $(".site-head");
  if (!head || !("IntersectionObserver" in window)) return;
  const strip = document.createElement("div");
  strip.setAttribute("aria-hidden", "true");
  Object.assign(strip.style, {
    position: "absolute",
    top: "0",
    left: "0",
    width: "1px",
    height: `${SCROLLED_PX}px`,
    pointerEvents: "none",
  });
  everyPage(() => {
    if (!strip.isConnected) document.body.prepend(strip);
  });
  new IntersectionObserver(([seen]) => {
    head.classList.toggle("is-scrolled", seen?.isIntersecting === false);
  }).observe(strip);
};
