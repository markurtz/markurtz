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

import { $$ } from "./dom";

/** How long each cover shows, in ms. */
export const SLIDE_MS = 6000;

/** Starts each top's slideshow; returns a stop for each. */
export const initSlides = (root: ParentNode = document): (() => void)[] => {
  const tops = $$("[data-slides]", root);
  if (tops.length === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
  return tops.map((top) => {
    const slides = $$(".dv-slide", top);
    // The first picture is shown at 0; the others take turns over it.
    let at = 0;
    let held = false;
    const hold = (on: boolean) => (): void => {
      held = on;
    };
    top.addEventListener("pointerenter", hold(true));
    top.addEventListener("pointerleave", hold(false));
    top.addEventListener("focusin", hold(true));
    top.addEventListener("focusout", hold(false));
    const timer = setInterval(() => {
      if (document.hidden || held) return;
      at += 1;
      slides.forEach((s, i) => s.classList.toggle("is-on", i === at - 1));
      if (at > slides.length) clearInterval(timer);
    }, SLIDE_MS);
    return () => clearInterval(timer);
  });
};
