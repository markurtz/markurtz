// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Share button and its menu on a page about one thing. The menu opens on a click, tap or key,
 * moves by the arrow keys, Home and End, and closes with Escape, Tab, a click elsewhere or a pick.
 * A pick copies its text, and the button says what it copied ("Link copied") for a moment.
 *
 * @module
 */

import { $, $$, closest, moveFor } from "./dom";
import { uiText } from "./strings";

/** How long the button says what it copied, in ms. */
const SAID_MS = 1800;

/** The button and menu of one Share. */
const partsOf = (share: HTMLElement): { button: HTMLButtonElement; menu: HTMLElement } => ({
  // ShareButton.astro always renders both.
  button: $<HTMLButtonElement>(".share-btn", share) as HTMLButtonElement,
  menu: $(".share-menu", share) as HTMLElement,
});

/** Opens or closes one Share's menu. */
const setOpen = (share: HTMLElement, open: boolean, focus = false): void => {
  const { button, menu } = partsOf(share);
  button.setAttribute("aria-expanded", String(open));
  menu.hidden = !open;
  if (open && focus) $("[role=menuitem]", menu)?.focus();
};

/** Each button's timer that puts its label back. */
const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Copies one pick's text, and has the button say so for a moment. */
const copyPick = async (share: HTMLElement, pick: HTMLElement): Promise<void> => {
  const { button } = partsOf(share);
  let ok = true;
  try {
    // ShareButton.astro writes both on every pick.
    await navigator.clipboard.writeText(pick.dataset["shareCopy"] as string);
  } catch {
    ok = false;
  }
  const say = $("[data-share-say]", button) as HTMLElement;
  const before = button.dataset["label"] ?? say.textContent ?? "";
  button.dataset["label"] = before;
  say.textContent = ok ? (pick.dataset["done"] as string) : uiText("copy.failed");
  // The button's own name stays "Share …", so screen readers hear what happened here.
  // ShareButton.astro writes it beside the menu.
  const live = $("[data-share-live]", share) as HTMLElement;
  live.textContent = say.textContent;
  button.classList.add("is-said");
  clearTimeout(timers.get(button));
  timers.set(
    button,
    setTimeout(() => {
      say.textContent = before;
      button.classList.remove("is-said");
      // Emptied, so the same copy again is new text, and is heard again.
      live.textContent = "";
    }, SAID_MS),
  );
};

/** Ends the last page's listener on the document, so a page brought in doesn't add a second. */
let outside: AbortController | undefined;

/** Wires every Share on the page. */
export const initShare = (root: ParentNode = document): void => {
  outside?.abort();
  outside = new AbortController();
  const shares = $$("[data-share]", root);
  for (const share of shares) {
    share.hidden = false;
    const { button, menu } = partsOf(share);
    button.addEventListener("click", () => {
      const open = button.getAttribute("aria-expanded") !== "true";
      for (const other of shares) if (other !== share) setOpen(other, false);
      setOpen(share, open, open);
    });
    share.addEventListener("keydown", (e) => {
      if (button.getAttribute("aria-expanded") !== "true") return;
      if (e.key === "Escape") {
        // The key is spent here: the cook dock under the page stays open.
        e.preventDefault();
        setOpen(share, false);
        button.focus();
        return;
      }
      if (e.key === "Tab") {
        setOpen(share, false);
        return;
      }
      const entries = $$("[role=menuitem]", menu);
      const to = moveFor(
        e.key,
        entries.indexOf(document.activeElement as HTMLElement),
        entries.length,
      );
      if (to === undefined) return;
      e.preventDefault();
      entries[to]?.focus();
    });
    menu.addEventListener("click", (e) => {
      const pick = closest(e, "[data-share-copy]");
      if (!pick) return;
      setOpen(share, false);
      button.focus();
      void copyPick(share, pick);
    });
  }
  document.addEventListener(
    "click",
    (e) => {
      for (const share of shares) if (!share.contains(e.target as Node)) setOpen(share, false);
    },
    { signal: outside.signal },
  );
};
