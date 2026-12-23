// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A photo's or film's About panel (AboutPanel.astro): its info button shows, opens the panel as a
 * modal dialog, and the close button, Escape or a click beside the panel closes it, giving focus
 * back to the button.
 *
 * @module
 */

import { $, $$ } from "./dom";

/**
 * Wires a panel's close button, and the click beside it where the browser doesn't do that itself.
 *
 * @param dlg The panel.
 */
export const wireAbout = (dlg: HTMLDialogElement): void => {
  $("[data-about-close]", dlg)?.addEventListener("click", () => dlg.close());
  // A click beside the panel closes it by itself where the browser has closedby="any".
  if ("closedBy" in HTMLDialogElement.prototype) return;
  dlg.addEventListener("click", (e) => {
    // A click on the backdrop lands on the dialog itself, and so does one on the panel's own empty
    // space below its words: only a click outside the panel's box closes it.
    if (e.target !== dlg) return;
    const box = dlg.getBoundingClientRect();
    const inside =
      e.clientX >= box.left &&
      e.clientX <= box.right &&
      e.clientY >= box.top &&
      e.clientY <= box.bottom;
    if (!inside) dlg.close();
  });
};

/** Wires every info button on the page to its panel. */
export const initAbout = (root: ParentNode = document): void => {
  for (const open of $$<HTMLButtonElement>("[data-about-open]", root)) {
    const dlg = document.getElementById(open.dataset["aboutOpen"] as string);
    if (!(dlg instanceof HTMLDialogElement)) continue;
    wireAbout(dlg);
    open.hidden = false;
    open.addEventListener("click", () => dlg.showModal());
    dlg.addEventListener("close", () => open.focus());
  }
};
