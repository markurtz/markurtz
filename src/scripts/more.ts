// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * More: the third button on every photo and film, with Share, Open its page and Copy credit line.
 *
 * @module
 */

import { $, closest, copyText } from "./dom";

/** One menu entry. */
const item = (act: string, label: string): string =>
  `<button type="button" role="menuitem" data-act="${act}">${label}</button>`;

/** Wires the More menu. */
export const initMore = (): void => {
  const menu = document.createElement("div");
  menu.className = "tile-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  document.body.append(menu);
  let menuFor: HTMLElement | null = null;
  const closeMenu = (): void => {
    if (menu.hidden) return;
    menu.hidden = true;
    menuFor?.setAttribute("aria-expanded", "false");
    menuFor?.focus();
    menuFor = null;
  };
  document.addEventListener("click", (e) => {
    const more = closest(e, "[data-more]");
    if (!more) {
      if (!closest(e, ".tile-menu")) closeMenu();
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
      ...(typeof navigator.share === "function" ? [item("share", "Share…")] : []),
      ...(more.dataset["local"] ? [item("open", "Open its page")] : []),
      item("credit", "Copy credit line"),
    ];
    menu.innerHTML = items.join("");
    const host = more.closest("dialog");
    (host ?? document.body).append(menu);
    menu.classList.toggle("is-fixed", Boolean(host));
    menu.hidden = false;
    const b = more.getBoundingClientRect();
    const w = menu.offsetWidth;
    const ox = host ? 0 : scrollX;
    const oy = host ? 0 : scrollY;
    menu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, b.right - w)) + ox}px`;
    menu.style.top = `${b.bottom + 6 + oy}px`;
    $("[role=menuitem]", menu)?.focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });
  menu.addEventListener("click", (e) => {
    const b = closest(e, "[data-act]");
    const m = menuFor;
    if (!b || !m) return;
    const act = b.dataset["act"];
    closeMenu();
    if (act === "share")
      navigator.share({ url: m.dataset["page"] ?? location.href }).catch(() => undefined);
    if (act === "open" && m.dataset["local"]) location.href = m.dataset["local"];
    if (act === "credit") void copyText(m, m.dataset["credit"] ?? "");
  });
};
