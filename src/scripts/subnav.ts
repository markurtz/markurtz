// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Sub-page cards (pick D, 2026-11-24): pointing at or focusing a card redraws the page-top art as
 * that page; leaving the row returns to the page's own picture after 0.9 s. Never re-mounts the
 * picture already shown.
 *
 * @module
 */

import { $, closest } from "./dom";

declare global {
  interface Window {
    PageArt?: { init(root?: ParentNode): void };
  }
}

/** Swaps the page-top art for a card's subject. */
const swap = (key: string | undefined): void => {
  const old = $(".ph .ph-art");
  if (!key || !old || !window.PageArt || old.dataset["pageArt"] === key) return;
  const el = document.createElement("div");
  el.className = "ph-art page-art";
  el.dataset["pageArt"] = key;
  el.setAttribute("data-page-art-once", "");
  if (old.dataset["pageArtLabel"]) el.dataset["pageArtLabel"] = old.dataset["pageArtLabel"];
  // The page's own art: the first swap remembers it, and each later one carries it along.
  el.dataset["scHome"] = old.dataset["scHome"] ?? (old.dataset["pageArt"] as string);
  old.replaceWith(el);
  if (el.parentElement) window.PageArt.init(el.parentElement);
};

/** Wires the sub-page cards, if the page has them. */
export const initSubnav = (): void => {
  const list = $(".sp-handlist");
  if (!list) return;
  let timer = 0;
  const enter = (e: Event): void => {
    const card = closest(e, "[data-sc-hand]");
    if (!card) return;
    clearTimeout(timer);
    swap(card.dataset["scHand"]);
  };
  const back = (e: PointerEvent | FocusEvent): void => {
    if (e.relatedTarget instanceof Node && list.contains(e.relatedTarget)) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => swap($(".ph .ph-art")?.dataset["scHome"]), 900);
  };
  list.addEventListener("pointerover", enter);
  list.addEventListener("focusin", enter);
  list.addEventListener("pointerout", back);
  list.addEventListener("focusout", back);
};
