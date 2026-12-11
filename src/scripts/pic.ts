// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Photos over their blurred previews (media N-036): a photo still loading is hidden, so its preview
 * shows, and fades in once it has loaded or failed. Without this script the photo shows as it
 * loads, over the same preview.
 *
 * @module
 */

import { $$ } from "./dom";

/** The class that hides a photo while it loads (src/styles/site/01-base.css). */
export const WAITING = "pic-wait";

/** Wires every photo over a preview that has not loaded yet. */
export const initPics = (): void => {
  for (const img of $$<HTMLImageElement>(".pic > img:not(.pic-blur)")) {
    if (img.complete) continue;
    img.classList.add(WAITING);
    const show = (): void => img.classList.remove(WAITING);
    img.addEventListener("load", show, { once: true });
    img.addEventListener("error", show, { once: true });
  }
};
