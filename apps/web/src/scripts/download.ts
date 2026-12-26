// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Download button's list of files (DownloadButton.astro): it closes on Escape (focus back on
 * the button) or a click elsewhere, and Download all starts each file's download in turn, a moment
 * apart, as browsers allow one download at a time from a click.
 *
 * @module
 */

import { $, $$, downloadInTurn, startDownload } from "./dom";
import { uiText } from "./strings";

/** How long the line a screen reader hears after Download all stays, in ms. */
const LIVE_MS = 4000;

/** Ends the last page's listener on the document, so a page brought in doesn't add a second. */
let outside: AbortController | undefined;

/** Wires every Download button on the page. */
export const initDownloads = (root: ParentNode = document): void => {
  outside?.abort();
  outside = new AbortController();
  const all = $$<HTMLDetailsElement>("details[data-download]", root);
  for (const box of all) {
    const summary = $<HTMLElement>("summary", box);
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !box.open) return;
      e.preventDefault();
      box.open = false;
      summary?.focus();
    });
    const go = $<HTMLButtonElement>("[data-dl-all]", box);
    if (go) {
      go.hidden = false;
      go.addEventListener("click", () => {
        const links = $$<HTMLAnchorElement>("[data-dl-file]", box);
        // The line read out sits after the menu, not in it, and empties so the next press is
        // read out too.
        const live = box.nextElementSibling;
        if (live instanceof HTMLElement && "dlLive" in live.dataset) {
          live.textContent = uiText(links.length === 1 ? "lab.downloadingOne" : "lab.downloading", {
            n: links.length,
          });
          setTimeout(() => (live.textContent = ""), LIVE_MS);
        }
        // The pressed button hides with the menu: its own button takes the focus.
        box.open = false;
        summary?.focus();
        // Off while the files start: a second press would start each one twice.
        go.disabled = true;
        void downloadInTurn(
          links.map((a) => () => startDownload(a.href, a.download)),
          outside?.signal,
        ).finally(() => (go.disabled = false));
      });
    }
  }
  if (all.length === 0) return;
  document.addEventListener(
    "click",
    (e) => {
      for (const box of all) if (box.open && !box.contains(e.target as Node)) box.open = false;
    },
    { signal: outside.signal },
  );
};
