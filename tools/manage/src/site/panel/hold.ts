// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's reload after a write, held while the panel is open (mount.tsx lets it go once typing
 * pauses). Vite tells its listeners before it reloads the page, with the reload they may change.
 * This listens from the page's own first script, not from the panel: a write can land while the
 * page comes back with a field to put back, before the panel has started, and that reload is held
 * too and owed to the panel. On a page with no field to put back, it goes as the site sends it.
 *
 * @module
 */

import { readField } from "./reload.ts";
import { readOpen } from "./state.ts";

/**
 * A page no browser shows: Vite reloads only a page its reload names, so the reload the panel takes
 * over is sent here instead.
 */
export const HELD_PATH = "/_manage/held.html";

/** The page's globals: the panel's hold, once it has started, and a reload owed to it before. */
export const HOLD_HOOK = "__manageHold";
export const OWED = "__manageOwed";

/** Vite's channel in the page, as far as the hold uses it. */
export interface Hot {
  on(event: "vite:beforeFullReload", heard: (payload: { path?: string }) => void): void;
}

type Page = Record<string, unknown>;

/** Whether the panel will open on this page with a field to put back. */
const puttingBack = (): boolean =>
  readOpen() && readField(globalThis.location.pathname) !== undefined;

/** Holds the page's reloads: for the panel once it has started, else for the field it puts back. */
export const holdReloads = (
  hot: Hot | undefined,
  win: object = globalThis,
  opens: () => boolean = puttingBack,
): void =>
  hot?.on("vite:beforeFullReload", (payload) => {
    const page = win as Page;
    const hold = page[HOLD_HOOK];
    let held = false;
    if (typeof hold === "function") held = (hold as () => boolean)();
    else if (opens()) held = page[OWED] = true;
    if (held) payload.path = HELD_PATH;
  });

/** Whether a reload was held before the panel started, and forgets it. */
export const takeOwed = (win: object = globalThis): boolean => {
  const page = win as Page;
  const owed = page[OWED] === true;
  delete page[OWED];
  return owed;
};

holdReloads(import.meta.hot);
