// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Toolkit's cards. The page arrives with every list open; this closes them, opens the one a link
 * names (`toolkit/#lenses`), and wires each card's button and the Open all and Close all buttons.
 * Several cards can be open at once.
 *
 * @module
 */

import { $, $$ } from "./dom";

/** Opens or closes one card's list. */
const setOpen = (button: HTMLElement, open: boolean): void => {
  button.setAttribute("aria-expanded", String(open));
  const panel = document.getElementById(button.getAttribute("aria-controls") ?? "");
  if (panel) panel.hidden = !open;
};

/** Opens the card a link names, if it names one, and brings it into view. */
const openLinked = (buttons: readonly HTMLElement[]): void => {
  const id = decodeURIComponent(location.hash.slice(1));
  const button = buttons.find((b) => b.closest(".tk-card")?.id === id);
  if (!button) return;
  setOpen(button, true);
  button.closest(".tk-card")?.scrollIntoView({ block: "start" });
};

/** Wires Toolkit's cards, on the Toolkit page only. */
export const initToolkit = (): void => {
  const buttons = $$<HTMLElement>("[data-toolkit] .tk-toggle");
  if (buttons.length === 0) return;
  for (const b of buttons) {
    setOpen(b, false);
    b.addEventListener("click", () => setOpen(b, b.getAttribute("aria-expanded") !== "true"));
  }
  const all = $("[data-toolkit-all]");
  if (all) all.hidden = false;
  $("[data-open-all]")?.addEventListener("click", () => {
    for (const b of buttons) setOpen(b, true);
  });
  $("[data-close-all]")?.addEventListener("click", () => {
    for (const b of buttons) setOpen(b, false);
  });
  openLinked(buttons);
  addEventListener("hashchange", () => openLinked(buttons));
};
