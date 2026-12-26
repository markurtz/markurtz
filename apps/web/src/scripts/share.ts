// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Share button and its menu on a page about one thing. The menu opens on a click, tap or key,
 * moves by the arrow keys, Home and End, and closes with Escape, Tab, a click elsewhere or a pick.
 * A pick copies its text, and the button says what it copied ("Link copied") for a moment.
 *
 * @module
 */

import { $, $$, closest, copyText, moveFor } from "./dom";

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
      // ShareButton.astro writes both on every pick. The button's own name stays "Share …", so
      // what was copied is read out as well as shown.
      void copyText(
        partsOf(share).button,
        pick.dataset["shareCopy"] as string,
        pick.dataset["done"],
      );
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
