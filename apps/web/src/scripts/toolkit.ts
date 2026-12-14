// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Toolkit's cards. The page arrives with every list open; this closes them, opens the one a link
 * names (`toolkit/#lenses`), and wires each card's button and the Open all and Close all buttons.
 * Several cards can be open at once. A "From my toolkit" link (`toolkit/?for=lab/projects/x#saws`)
 * opens instead every card holding that page's gear, marks each piece, and shows the line at the
 * top that says whose it is, with keyboard focus on it; Clear puts the page back.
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

/** The pieces of gear a page used, by the key Toolkit's link names it with. */
const usedBy = (key: string): HTMLElement[] =>
  $$<HTMLElement>("[data-used]").filter((li) =>
    (li.dataset["used"] ?? "").split(" ").includes(key),
  );

/**
 * Shows what one page used, when the address names it (`?for=lab/projects/x`): opens the cards
 * that hold it and closes the rest, marks each piece, and shows and focuses the line at the top.
 *
 * @returns Whether the address named a page Toolkit knows.
 */
const showFor = (buttons: readonly HTMLElement[]): boolean => {
  const key = new URLSearchParams(location.search).get("for") ?? "";
  const line = $$<HTMLElement>("[data-tk-for]").find((p) => p.dataset["tkFor"] === key);
  if (!line) return false;
  const used = usedBy(key);
  const cards = new Set(used.map((li) => li.closest<HTMLElement>("[data-card]")?.dataset["card"]));
  for (const li of used) {
    li.classList.add("is-used");
    const tag = $<HTMLElement>(".tk-used", li);
    if (tag) tag.hidden = false;
  }
  for (const b of buttons) setOpen(b, cards.has(b.closest(".tk-card")?.id));
  line.hidden = false;
  // The link names the first card for browsers without scripts. Here the script scrolls to it
  // itself, so the card's name comes off the address: otherwise the browser jumps to it once the
  // page loads (Firefox after the load event too) and takes the focus off the line.
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
  const settle = (): void => {
    buttons
      .find((b) => cards.has(b.closest(".tk-card")?.id))
      ?.closest(".tk-card")
      ?.scrollIntoView({ block: "start" });
    line.focus({ preventScroll: true });
  };
  if (document.readyState === "complete") settle();
  else addEventListener("load", settle, { once: true });
  return true;
};

/** Takes the marks and the line away, closes every card and drops `?for=` from the address. */
const clearFor = (buttons: readonly HTMLElement[]): void => {
  for (const li of $$<HTMLElement>("[data-used].is-used")) {
    li.classList.remove("is-used");
    const tag = $<HTMLElement>(".tk-used", li);
    if (tag) tag.hidden = true;
  }
  for (const line of $$<HTMLElement>("[data-tk-for]")) line.hidden = true;
  for (const b of buttons) setOpen(b, false);
  history.replaceState(history.state, "", location.pathname);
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
  for (const b of $$<HTMLElement>("[data-tk-clear]"))
    b.addEventListener("click", () => clearFor(buttons));
  if (!showFor(buttons)) openLinked(buttons);
  addEventListener("hashchange", () => openLinked(buttons));
};
