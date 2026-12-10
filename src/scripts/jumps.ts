// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Jump bars: fade stops whose part is filtered away, and highlight the part in view.
 *
 * @module
 */

import { $$ } from "./dom";

/** Fades the stops whose target is hidden. Every stop has its data-jump (the selector needs it). */
export const syncJumps = (): void => {
  for (const a of $$("[data-jump]")) {
    const target = document.getElementById(a.dataset["jump"] as string);
    a.classList.toggle("is-off", !target || Boolean(target.closest("[hidden]")));
  }
};

/** Watches the parts each jump bar points at. */
export const initJumps = (): void => {
  const links = $$("[data-jump]");
  if (!links.length || !("IntersectionObserver" in window)) return;
  const seen = new Set<string>();
  const bars = new Set(
    links.map((a) => a.closest(".jump")).filter((b): b is HTMLElement => b instanceof HTMLElement),
  );
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) seen.add(entry.target.id);
        else seen.delete(entry.target.id);
      }
      for (const bar of bars) {
        const stops = $$("[data-jump]", bar);
        const current = stops.find((a) => seen.has(a.dataset["jump"] as string));
        for (const a of stops) {
          if (a === current) a.setAttribute("aria-current", "true");
          else a.removeAttribute("aria-current");
        }
      }
    },
    { rootMargin: "-90px 0px -55% 0px" },
  );
  for (const a of links) {
    const target = document.getElementById(a.dataset["jump"] as string);
    if (target) observer.observe(target);
  }
  syncJumps();
};
