// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The header's page lists: the small arrow beside a section's name opens the pages under it. It
 * opens on a click, tap or key, never on hover alone, and closes with Escape, a click elsewhere or
 * when focus leaves it. One list is open at a time.
 *
 * @module
 */

import { $$ } from "./dom";

/** The list of pages an arrow opens. */
const listOf = (b: HTMLElement): HTMLElement | null =>
  document.getElementById(b.getAttribute("aria-controls") ?? "");

/** Opens or closes one arrow's list. */
const setOpen = (b: HTMLElement, open: boolean): void => {
  b.setAttribute("aria-expanded", String(open));
  const list = listOf(b);
  if (list) list.hidden = !open;
};

/** Wires the arrows in the header. */
export const initMenu = (): void => {
  const arrows = $$<HTMLButtonElement>(".nav-arrow");
  if (arrows.length === 0) return;
  const closeAll = (except?: HTMLElement): void => {
    for (const b of arrows) if (b !== except) setOpen(b, false);
  };
  for (const b of arrows) {
    b.addEventListener("click", () => {
      const open = b.getAttribute("aria-expanded") !== "true";
      closeAll(b);
      setOpen(b, open);
    });
    const item = b.closest("li");
    item?.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || b.getAttribute("aria-expanded") !== "true") return;
      // The key is spent here: the dock under the header stays open.
      e.preventDefault();
      setOpen(b, false);
      b.focus();
    });
    // Safari doesn't focus a link that's clicked, so pressing a page in the list moves the focus to
    // nothing, before the click; the list stays open through a press inside it, and the click
    // outside it or the page it opens closes it.
    let pressing = false;
    item?.addEventListener("pointerdown", () => {
      pressing = true;
    });
    const release = (): void => {
      pressing = false;
    };
    // Let go anywhere, after the click that follows it.
    document.addEventListener("pointerup", () => setTimeout(release));
    document.addEventListener("pointercancel", release);
    item?.addEventListener("focusout", (e) => {
      const to = e.relatedTarget as Node | null;
      if (item.contains(to) || (to === null && pressing)) return;
      setOpen(b, false);
    });
  }
  document.addEventListener("click", (e) => {
    if (!(e.target as Element | null)?.closest(".nav-item")) closeAll();
  });
};
