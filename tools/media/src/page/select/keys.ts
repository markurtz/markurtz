// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The keys a view takes for itself, on top of the window's: each view hands {@link useViewKeys} a
 * handler that says whether it used a key. Keys wait while a dialog or drawer is open, and while a
 * field has the cursor, except the few a handler takes even then. A control keeps the keys it uses
 * (Enter and Space on a button or link, the arrows too on a tab, menu item, list or slider); every
 * other key, and every key on a picture's tile, is the view's.
 *
 * @module
 */

import { useEffect, useEffectEvent } from "react";
import { held, typing } from "../shell/keys.ts";

/** A view's keys: true when it used the key, so the browser doesn't too. */
export type KeyHandler = (e: KeyboardEvent) => boolean;

/** The keys a control that moves within itself uses, besides Enter and Space. */
const MOVING = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);

/** Controls that move within themselves with the arrows. */
const MOVERS =
  '[role="tab"], [role="menuitem"], [role="option"], [role="radio"], [role="slider"], select, input';

/** Whether a key is one the focused control uses itself; a picture's tile leaves all to the view. */
export const aimedElsewhere = (e: KeyboardEvent): boolean => {
  const at = e.target;
  if (!(at instanceof HTMLElement) || at.closest(".tile")) return false;
  if (MOVING.has(e.key)) return at.closest(MOVERS) !== null;
  return (
    (e.key === "Enter" || e.key === " ") &&
    at.closest('button, a[href], summary, [role="button"], [tabindex]') !== null
  );
};

/**
 * Listens for a view's keys while it is shown.
 *
 * @param always Keys taken even while a field has the cursor, such as Page Down in Single.
 */
export const useViewKeys = (handler: KeyHandler, always: readonly string[] = []): void => {
  // The latest handler, so a key sees what is on screen now, not what was when it was added.
  const handle = useEffectEvent(handler);
  const keep = always.join(" ");
  useEffect(() => {
    const listen = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || held()) return;
      if (typing(e) ? !keep.split(" ").includes(e.key) : aimedElsewhere(e)) return;
      if (handle(e)) e.preventDefault();
    };
    globalThis.addEventListener("keydown", listen);
    return () => globalThis.removeEventListener("keydown", listen);
  }, [keep]);
};

/** Whether the arrow is one of the four. */
export const isArrow = (key: string): key is "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" =>
  key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
