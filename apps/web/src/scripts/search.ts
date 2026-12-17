// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site search's way in, on every public page: the header button, Ctrl K / Cmd K, and any other
 * search box on the page. Nothing else of the search loads until it opens; then the dialog's script
 * (src/scripts/search-dialog.ts), and from there Pagefind's.
 *
 * @module
 */

import { $, $$ } from "./dom";
import type { OpenSearch } from "./search-dialog";

/** The dialog's script, as much of it as the way in uses. */
export interface DialogScript {
  initDialog: (button: HTMLElement, dialog: HTMLDialogElement) => OpenSearch | undefined;
}

/** Whether a key press is the search shortcut: Ctrl K or Cmd K, never a bare letter. */
export const isShortcut = (
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
): boolean => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";

/** Loads the dialog's script, in a file of its own. */
const importDialog = (): Promise<DialogScript> => import("./search-dialog");

/**
 * Shows the search button and wires what opens search, on pages that have it.
 *
 * @param loadDialog How the dialog's script is loaded.
 */
export const initSearch = (loadDialog: () => Promise<DialogScript> = importDialog): void => {
  const button = $<HTMLButtonElement>("[data-search-open]");
  const dialog = $<HTMLDialogElement>("[data-search-dialog]");
  if (!button || !dialog) return;
  // Without script there is no search, so the button shows only now.
  button.hidden = false;
  let ready: Promise<OpenSearch | undefined> | undefined;
  const open = (words?: string): void => {
    // What has focus now gets it back on close, even if the dialog takes a moment to load.
    const opener = document.activeElement as HTMLElement | null;
    ready ??= loadDialog()
      .then((script) => script.initDialog(button, dialog))
      .catch(() => {
        // Offline, say: the next open tries again.
        ready = undefined;
        return undefined;
      });
    void ready.then((go) => go?.(opener, words));
  };
  button.addEventListener("click", () => open());
  addEventListener("keydown", (e) => {
    if (isShortcut(e)) {
      e.preventDefault();
      open();
    }
  });
  // A chip that searches for its words (a photo's tag) opens the search instead of its link.
  // A click that opens a new tab or window follows the link.
  for (const link of $$<HTMLElement>("[data-search-words]"))
    link.addEventListener("click", (e) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      open(link.dataset["searchWords"]);
    });
  // A search box elsewhere on the page, such as the not-found page's, opens this one with its words.
  // Without JavaScript it submits as a plain form instead.
  for (const form of $$<HTMLFormElement>("form[data-search-from]"))
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      open(new FormData(form).get("q")?.toString() ?? "");
    });
};
