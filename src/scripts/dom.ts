// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Small DOM helpers shared by the site's scripts.
 *
 * @module
 */

import { uiText } from "./strings";

/** The first element that matches, or null. */
export const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T | null => root.querySelector<T>(selector);

/** Every element that matches, as an array. */
export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T[] => [...root.querySelectorAll<T>(selector)];

/** The closest element to an event's target that matches, or null. */
export const closest = <T extends Element = HTMLElement>(
  event: Event,
  selector: string,
): T | null => (event.target instanceof Element ? event.target.closest<T>(selector) : null);

/** Escapes text for HTML. */
export const esc = (text: string): string =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string,
  );

/** True when the visitor asked for less motion. */
export const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Copies text. A button with a `[data-say]` label (the photo link buttons) keeps its shape and just
 * says "Copied" for a moment.
 *
 * @returns Whether the copy worked.
 */
export const copyText = async (button: HTMLElement | null, text: string): Promise<boolean> => {
  const say = button ? $("[data-say]", button) : null;
  const target = say ?? button;
  const before = target ? target.innerHTML : "";
  let ok = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    ok = false;
  }
  if (!target || !button) return ok;
  target.textContent = uiText(ok ? "copy.done" : "copy.failed");
  button.classList.add("is-said");
  setTimeout(() => {
    target.innerHTML = before;
    button.classList.remove("is-said");
  }, 1500);
  return ok;
};
