// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The rule every pop-over, menu and panel keeps: one open at a time, and Esc or a click outside
 * closes it. Opening one closes the one before; a dialog or side panel opening closes them all.
 *
 * @module
 */

import { type RefObject, useEffect, useEffectEvent } from "react";

/** How to close the pop-over open now, if one is. */
let current: (() => void) | undefined;

/** Closes the pop-over open now, if there is one. */
export const closeLayers = (): void => {
  const close = current;
  current = undefined;
  close?.();
};

/**
 * Keeps the caller as the one pop-over open while it is shown: closes any other as it opens, and
 * closes it on Esc or on a press outside every element `inside` names.
 *
 * @param inside The pop-over itself and what opens it: a press on either isn't outside.
 */
export const useDismiss = (
  onClose: () => void,
  inside: readonly RefObject<HTMLElement | null>[],
): void => {
  const close = useEffectEvent(() => onClose());
  const within = useEffectEvent((target: EventTarget | null) =>
    inside.some((r) => target instanceof Node && r.current?.contains(target) === true),
  );
  useEffect(() => {
    const mine = (): void => close();
    if (current !== mine) closeLayers();
    current = mine;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close();
    };
    const press = (e: PointerEvent): void => {
      if (!within(e.target)) close();
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", press, true);
    return () => {
      if (current === mine) current = undefined;
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", press, true);
    };
  }, []);
};
