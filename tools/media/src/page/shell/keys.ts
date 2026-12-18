// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The window's own keys: `[` and `]` fold the side columns, 1 to 5 pick a view, `/` finds the
 * search box, `?` shows the shortcuts, Escape leaves a box or clears the selection. Keys a view
 * takes for itself (arrows, Space) are its own.
 *
 * @module
 */

import { useEffect } from "react";
import { type Store, VIEWS } from "../store/store.ts";

/** Whether a key press is typing into a field. */
export const typing = (e: KeyboardEvent): boolean =>
  e.target instanceof HTMLElement &&
  (/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);

/** The window's keys, while nothing modal is open. */
export const useShellKeys = (store: Store, blocked: boolean, onHelp: () => void): void => {
  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if (blocked || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        if (typing(e)) (e.target as HTMLElement).blur();
        else store.clear();
        return;
      }
      if (typing(e)) return;
      const view = VIEWS[Number(e.key) - 1];
      if (view) store.setView(view);
      else if (e.key === "[") store.fold("shell.left");
      else if (e.key === "]") store.fold("shell.right");
      else if (e.key === "?") onHelp();
      else if (e.key === "/") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>("[data-search]")?.focus();
      }
    };
    globalThis.addEventListener("keydown", keys);
    return () => globalThis.removeEventListener("keydown", keys);
  }, [store, blocked, onHelp]);
};
