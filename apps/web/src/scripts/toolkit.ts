// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Toolkit's "From my toolkit" view. A link from a project, recipe or album
 * (`toolkit/?for=lab/projects/x#woodworking-ryobi-table-saw`) marks each piece of gear that page
 * used, shows the line at the top that says whose it is, with keyboard focus on it, and brings the
 * piece the address names (else the first) into view; Clear puts the page back.
 *
 * @module
 */

import { $, $$, focusLost, hashTarget } from "./dom";

/** The pieces of gear a page used, by the key Toolkit's link names it with. */
const usedBy = (key: string): HTMLElement[] =>
  $$<HTMLElement>("[data-used]").filter((li) =>
    (li.dataset["used"] ?? "").split(" ").includes(key),
  );

/** Marks one piece of gear as used, or takes the mark away. */
const mark = (li: HTMLElement, used: boolean): void => {
  li.classList.toggle("is-used", used);
  const tag = $<HTMLElement>(".tk-used", li);
  if (tag) tag.hidden = !used;
};

/**
 * Shows what one page used, when the address names it (`?for=lab/projects/x`): marks each piece,
 * and shows and focuses the line at the top.
 */
const showFor = (): void => {
  const key = new URLSearchParams(location.search).get("for") ?? "";
  const line = $$<HTMLElement>("[data-tk-for]").find((p) => p.dataset["tkFor"] === key);
  if (!line) return;
  const used = usedBy(key);
  for (const li of used) mark(li, true);
  line.hidden = false;
  // The link names a piece (a photo's lens chip names that lens), the first one for browsers
  // without scripts. Here the script scrolls to it itself, so its name comes off the address:
  // otherwise the browser jumps to it once the page loads (Firefox after the load event too) and
  // takes the focus off the line.
  const named = hashTarget();
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
  const settle = (): void => {
    if (named) named.scrollIntoView({ block: "center" });
    else used[0]?.closest(".tk-kind")?.scrollIntoView({ block: "start" });
    line.focus({ preventScroll: true });
  };
  if (document.readyState === "complete") settle();
  // In a task after the load event, not in it: when Firefox couldn't jump to the name while the
  // page loaded (its layout wasn't ready yet), it jumps right after the load event's handlers, to
  // the name it kept from before it came off the address, and takes the focus off the line.
  else addEventListener("load", () => setTimeout(settle), { once: true });
};

/** Takes the marks and the line away and drops `?for=` from the address. */
const clearFor = (): void => {
  for (const li of $$<HTMLElement>("[data-used].is-used")) mark(li, false);
  for (const line of $$<HTMLElement>("[data-tk-for]")) line.hidden = true;
  history.replaceState(history.state, "", location.pathname);
  // The button pressed went with its line: the keyboard goes on from the page's heading.
  const heading = $<HTMLElement>("h1");
  if (heading && focusLost()) {
    heading.tabIndex = -1;
    heading.focus();
  }
};

/** Wires Toolkit's "From my toolkit" view, on the Toolkit page only. */
export const initToolkit = (): void => {
  if (!$(".tk-kinds")) return;
  for (const b of $$<HTMLElement>("[data-tk-clear]")) b.addEventListener("click", clearFor);
  showFor();
};
