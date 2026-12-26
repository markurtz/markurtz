// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A photo's or film's About panel (AboutPanel.astro): its info button shows, and opens the panel
 * as a modal dialog; the close button, Escape or a click beside the panel closes it, and focus
 * goes back to the button as it does for any modal dialog. The buttons open and close it by
 * themselves where the browser has command buttons, and a click beside it closes it where the
 * browser has `closedby`; elsewhere they are done here.
 *
 * @module
 */

import { $, $$, closeOnBackdrop } from "./dom";

/** Whether the browser acts on a button's `commandfor` and `command`. */
const commands = (): boolean => "command" in HTMLButtonElement.prototype;

/**
 * Wires a panel's close button, and the click beside it, where the browser doesn't do them itself.
 *
 * @param dlg The panel.
 */
export const wireAbout = (dlg: HTMLDialogElement): void => {
  if (!commands()) $("[data-about-close]", dlg)?.addEventListener("click", () => dlg.close());
  closeOnBackdrop(dlg);
};

/** Shows every info button on the page that has its panel. */
export const initAbout = (root: ParentNode = document): void => {
  for (const open of $$<HTMLButtonElement>("[data-about-open]", root)) {
    const dlg = document.getElementById(open.dataset["aboutOpen"] as string);
    if (!(dlg instanceof HTMLDialogElement)) continue;
    wireAbout(dlg);
    open.hidden = false;
    if (!commands()) open.addEventListener("click", () => dlg.showModal());
  }
};
