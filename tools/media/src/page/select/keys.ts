// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The keys a view takes for itself, on top of the window's: each view hands {@link useViewKeys} a
 * handler that says whether it used a key. Keys wait while a dialog or drawer is open, and while a
 * field has the cursor, except the few a handler takes even then. A key aimed at a button, link or
 * other control (Enter or Space on Sync, a tab, a counter) is that control's: a view takes keys
 * only from the page itself or a picture's tile.
 *
 * @module
 */

import { useEffect, useRef } from "react";
import { typing } from "../shell/keys.ts";

/** A view's keys: true when it used the key, so the browser doesn't too. */
export type KeyHandler = (e: KeyboardEvent) => boolean;

/** Whether a key is aimed at a control of its own: anything focused but the page and the tiles. */
export const aimedElsewhere = (e: KeyboardEvent): boolean =>
  e.target instanceof HTMLElement &&
  e.target !== document.body &&
  e.target.closest(".tile") === null &&
  e.target.closest("button, a[href], [role], [tabindex], summary, input, select, textarea") !==
    null;

/** Whether a dialog or drawer is open, which holds every key of the window. */
const held = (): boolean => document.querySelector("dialog[open]") !== null;

/**
 * Listens for a view's keys while it is shown.
 *
 * @param always Keys taken even while a field has the cursor, such as Page Down in Single.
 */
export const useViewKeys = (handler: KeyHandler, always: readonly string[] = []): void => {
  const current = useRef(handler);
  current.current = handler;
  const keep = always.join(" ");
  useEffect(() => {
    const listen = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || held()) return;
      if (typing(e) ? !keep.split(" ").includes(e.key) : aimedElsewhere(e)) return;
      if (current.current(e)) e.preventDefault();
    };
    globalThis.addEventListener("keydown", listen);
    return () => globalThis.removeEventListener("keydown", listen);
  }, [keep]);
};

/** Whether the arrow is one of the four. */
export const isArrow = (key: string): key is "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" =>
  key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
