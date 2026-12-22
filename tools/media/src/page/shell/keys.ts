// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The window's own keys: Alt (⌥) with 1 to 6 picks a view (plain digits are left for quick tags),
 * `[` and `]` fold the side columns, `/` finds the search box, `?` shows the shortcuts, Escape
 * leaves a box or clears the selection. Keys a view takes for itself (arrows, Space) are its own.
 * While any dialog or drawer is open ({@link useHoldKeys}), the window's keys wait.
 *
 * @module
 */

import { useEffect } from "react";
import { type Store, VIEWS } from "../store/store.ts";

/** How many dialogs and drawers are open now. */
let holding = 0;

/** Holds the window's keys while the caller is shown: every dialog and drawer does. */
export const useHoldKeys = (): void => {
  useEffect(() => {
    holding += 1;
    return () => {
      holding -= 1;
    };
  }, []);
};

/** Whether a dialog or drawer is open: the one rule every part's keys wait by. */
export const held = (): boolean => holding > 0;

/** Whether a key press is typing into a field. */
export const typing = (e: KeyboardEvent): boolean =>
  e.target instanceof HTMLElement &&
  (/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);

/** The view an Alt and digit picks, by the key's place (⌥1 types ¡ on a Mac). */
const viewOf = (e: KeyboardEvent) =>
  e.altKey && !e.metaKey && !e.ctrlKey
    ? VIEWS[Number(/^Digit(\d)$/.exec(e.code)?.[1]) - 1]
    : undefined;

/** The window's keys, while nothing modal is open. */
export const useShellKeys = (store: Store, blocked: boolean, onHelp: () => void): void => {
  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if (blocked || held()) return;
      // In a field, ⌥ and a digit types a sign, so it never picks a view there.
      const view = typing(e) ? undefined : viewOf(e);
      if (view) {
        e.preventDefault();
        store.setView(view);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        if (typing(e)) (e.target as HTMLElement).blur();
        else store.clear();
        return;
      }
      if (typing(e)) return;
      if (e.key === "[") store.fold("shell.left");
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
