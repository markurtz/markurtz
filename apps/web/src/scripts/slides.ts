// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page top's cover slideshow: its first picture stays, and each other cover fades in over it in
 * turn, then out again, so the first comes back, and there it stops: it plays once, as the page
 * art does. It holds still while the pointer or focus is on the top, and while the page is out of
 * sight. Nothing moves when the reader asks for reduced motion.
 *
 * @module
 */

import { $$, reducedMotion } from "./dom";

/** How long each cover shows, in ms. */
export const SLIDE_MS = 6000;

/** The stop of a slideshow that never started. */
const nothing = (): void => {};

/**
 * Plays one top's covers once: each of `slides` takes a turn over the first picture, which shows
 * again at the end. It waits while the pointer is on the top, while the keyboard is in it, while
 * the tab is hidden and while the top is (a view put away), and ends when the top leaves the page.
 *
 * @param top The top, which holds the pictures.
 * @param slides The pictures after the first, in order.
 * @returns Stops it.
 */
export const playSlides = (top: HTMLElement, slides: readonly HTMLElement[]): (() => void) => {
  if (slides.length === 0 || reducedMotion()) return nothing;
  // The first picture is shown at 0; the others take turns over it.
  let at = 0;
  // The pointer and the keyboard each hold it on their own: one leaving doesn't let go for both.
  let hovered = false;
  let focused = false;
  top.addEventListener("pointerenter", () => (hovered = true));
  top.addEventListener("pointerleave", () => (hovered = false));
  top.addEventListener("focusin", () => (focused = true));
  top.addEventListener("focusout", () => (focused = false));
  const timer = setInterval(() => {
    if (!top.isConnected) {
      clearInterval(timer);
      return;
    }
    if (document.hidden || hovered || focused || top.closest("[hidden]")) return;
    at += 1;
    slides.forEach((s, i) => s.classList.toggle("is-on", i === at - 1));
    if (at > slides.length) clearInterval(timer);
  }, SLIDE_MS);
  return () => clearInterval(timer);
};

/** Starts each top's slideshow; returns a stop for each. */
export const initSlides = (root: ParentNode = document): (() => void)[] =>
  $$("[data-slides]", root).map((top) => playSlides(top, $$(".dv-slide", top)));
