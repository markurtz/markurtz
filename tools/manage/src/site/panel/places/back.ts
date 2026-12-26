// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where the focus goes back to once a place is set: the control that opened the picker, or the one
 * just before it when that went away with its menu. Setting a place writes, and the write redraws
 * the page and the panel with it, so the control is kept by its name and found again after.
 *
 * @module
 */

import { type RefObject, useLayoutEffect } from "react";
import { keepFocus, readKept } from "../structure/kept.ts";

/** The key the control is kept under (see kept.ts). */
const KEY = "place-back";

/** How long a kept control waits for the page to be drawn again (ms). */
export const BACK_MS = 10_000;

/** What takes the focus. */
const FOCUSABLE = "button, a[href], summary, [role=button]";

/** A control kept by its name: which of that name it is, and when it was kept. */
interface Back {
  readonly label: string;
  readonly nth: number;
  readonly at: number;
  /** Which hand-back this is, so a screen takes each one once. */
  readonly turn?: string;
}

/** Hand-backs counted, to tell two made in the same moment apart. */
let turns = 0;

/** The hand-back this page's screen has taken: it takes the focus for it once, not on each draw. */
let taken: string | undefined;

const labelOf = (el: Element): string =>
  el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";

/** The controls around a node, in order: its shadow root's or its page's. */
const controlsIn = (scope: ParentNode): HTMLElement[] => [
  ...scope.querySelectorAll<HTMLElement>(FOCUSABLE),
];

/**
 * The control a picker hands the focus back to: the one that opened it while it is still on the
 * page, else the last one before the picker.
 */
export const backFrom = (form: HTMLElement, opener: Element | null): HTMLElement | undefined => {
  if (opener instanceof HTMLElement && opener.isConnected && !form.contains(opener)) {
    const root = opener.getRootNode();
    if (opener !== (root as Document).body) return opener;
  }
  return controlsIn(form.getRootNode() as ParentNode).findLast(
    (el) =>
      !form.contains(el) &&
      (form.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) !== 0 &&
      !(el as HTMLButtonElement).disabled,
  );
};

/**
 * Hands the focus back now. With `keep`, when an edit was made, the control is also kept by its
 * name so it is found again once the write has redrawn the page; meanwhile a screen's heading
 * leaves the focus alone. A picker put away with nothing changed keeps nothing: no page is drawn
 * again for it.
 */
export const giveBack = (to: HTMLElement | undefined, now = Date.now(), keep = true): void => {
  if (!to) return;
  if (keep) {
    const label = labelOf(to);
    const same = controlsIn(to.getRootNode() as ParentNode).filter((el) => labelOf(el) === label);
    turns += 1;
    const back: Back = {
      label,
      nth: Math.max(0, same.indexOf(to)),
      at: now,
      turn: `${now}:${turns}`,
    };
    taken = undefined;
    try {
      sessionStorage.setItem(`manage:kept:${KEY}`, JSON.stringify(back));
      keepFocus(KEY, now);
    } catch {
      // Nowhere to keep it: the focus still goes back now.
    }
  }
  // Once the picker has left the page.
  queueMicrotask(() => {
    if (to.isConnected) to.focus({ preventScroll: true });
  });
};

/**
 * Puts the focus back on the kept control as the box the ref holds is drawn again, once for each
 * hand-back: never from a field being typed in, and never again after the focus has moved on.
 */
export const usePlaceBack = (ref: RefObject<HTMLElement | null>): void => {
  useLayoutEffect(() => {
    const back = readKept<Back | null>(KEY, null);
    if (!back) return;
    if (Date.now() - back.at > BACK_MS) {
      sessionStorage.removeItem(`manage:kept:${KEY}`);
      return;
    }
    const turn = back.turn ?? String(back.at);
    if (taken === turn) return;
    const box = ref.current;
    const to = box
      ? controlsIn(box).filter((el) => labelOf(el) === back.label)[back.nth]
      : undefined;
    if (!to) return;
    taken = turn;
    const at = (to.getRootNode() as Document | ShadowRoot).activeElement;
    if (at && ["input", "textarea", "select"].includes(at.localName)) return;
    if (at !== to) to.focus({ preventScroll: true });
  });
};
