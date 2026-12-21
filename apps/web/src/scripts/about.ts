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
 * Wires a panel's close button and the click beside it.
 *
 * @param dlg The panel.
 */
export const wireAbout = (dlg: HTMLDialogElement): void => {
  $("[data-about-close]", dlg)?.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => {
    // A click on the backdrop lands on the dialog itself.
    if (e.target === dlg) dlg.close();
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
