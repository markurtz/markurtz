// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * More: the third button on every photo and film, with Share, Open its page and Copy credit line.
 * A menu by the keyboard too: the arrow keys, Home and End move through it, Escape and Tab close
 * it. It opens above its button when there is no room below, and closes with the viewer it is in.
 *
 * @module
 */

import { $, $$, closest, copyText, esc, moveFor, VIEWER_STEP } from "./dom";
import { uiText } from "./strings";

/** The gap between the menu and its button, and between the menu and the window's edge, in px. */
const GAP = 6;
const EDGE = 8;

/** One menu entry. */
const item = (act: string, label: string): string =>
  `<button type="button" role="menuitem" data-act="${esc(act)}">${esc(label)}</button>`;

/** Wires the More menu. */
export const initMore = (): void => {
  const menu = document.createElement("div");
  menu.className = "tile-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  document.body.append(menu);
  let menuFor: HTMLElement | null = null;
  const closeMenu = (focus = true): void => {
    if (menu.hidden) return;
    menu.hidden = true;
    menuFor?.setAttribute("aria-expanded", "false");
    if (focus) menuFor?.focus();
    menuFor = null;
  };
  document.addEventListener("click", (e) => {
    const more = closest(e, "[data-more]");
    if (!more) {
      // A press elsewhere keeps the focus it gave: only the menu's own closes hand it back.
      if (!closest(e, ".tile-menu")) closeMenu(false);
      return;
    }
    if (menuFor === more) {
      closeMenu();
      return;
    }
    closeMenu();
    menuFor = more;
    more.setAttribute("aria-expanded", "true");
    const items = [
      ...(typeof navigator.share === "function" ? [item("share", uiText("more.share"))] : []),
      ...(more.dataset["local"] ? [item("open", uiText("more.open"))] : []),
      item("credit", uiText("more.credit")),
    ];
    menu.innerHTML = items.join("");
    menu.setAttribute("aria-label", uiText("more.label"));
    const host = more.closest("dialog");
    (host ?? document.body).append(menu);
    menu.classList.toggle("is-fixed", Boolean(host));
    menu.hidden = false;
    const b = more.getBoundingClientRect();
    const w = menu.offsetWidth;
    const ox = host ? 0 : scrollX;
    const oy = host ? 0 : scrollY;
    const h = menu.offsetHeight;
    const below = b.bottom + GAP;
    const top = below + h > innerHeight - EDGE ? Math.max(EDGE, b.top - GAP - h) : below;
    menu.style.left = `${Math.max(EDGE, Math.min(innerWidth - w - EDGE, b.right - w)) + ox}px`;
    menu.style.top = `${top + oy}px`;
    $("[role=menuitem]", menu)?.focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") closeMenu();
  });
  // The viewer's next photo has its own buttons: a menu open for the last one goes with it.
  document.addEventListener(VIEWER_STEP, () => closeMenu(false));
  menu.addEventListener("keydown", (e) => {
    const entries = $$("[role=menuitem]", menu);
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const to = moveFor(e.key, at, entries.length);
    if (to === undefined) return;
    e.preventDefault();
    entries[to]?.focus();
  });
  // A viewer that closes takes its menu with it: hide the menu and keep it on the page.
  document.addEventListener(
    "close",
    (e) => {
      // A close event's target is always an element, such as a dialog.
      if (!(e.target as Node).contains(menu)) return;
      closeMenu(false);
      document.body.append(menu);
    },
    true,
  );
  menu.addEventListener("click", (e) => {
    const b = closest(e, "[data-act]");
    const m = menuFor;
    if (!b || !m) return;
    const act = b.dataset["act"];
    closeMenu();
    // LinkBtn writes data-page and data-credit on every More button.
    if (act === "share")
      navigator.share({ url: m.dataset["page"] as string }).catch(() => undefined);
    if (act === "open" && m.dataset["local"]) location.href = m.dataset["local"];
    if (act === "credit") void copyText(m, m.dataset["credit"] as string);
  });
};
