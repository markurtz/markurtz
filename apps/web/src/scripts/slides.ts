// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page top's cover slideshow: its first picture stays, and each other cover fades in over it in
 * turn, then out again, so the first comes back. Nothing moves when the reader asks for reduced
 * motion, and it waits while the page is out of sight.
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
    const timer = setInterval(() => {
      if (document.hidden) return;
      at = (at + 1) % (slides.length + 1);
      slides.forEach((s, i) => s.classList.toggle("is-on", i === at - 1));
    }, SLIDE_MS);
    return () => clearInterval(timer);
  });
};
