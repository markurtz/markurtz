// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The interface strings a browser script writes, read from the page's JSON block
 * so the words stay in src/i18n/ui.ts.
 *
 * @module
 */

import { CLIENT_STRINGS_ID, type ClientKey } from "../i18n/ui";
import { fillSlots } from "../lib/fill";

/** The page's block the strings were read from; a page a tab band brings in has its own. */
let block: HTMLElement | null = null;
/** Each script string by key, read once from the block. */
let strings: Partial<Record<ClientKey, string>> = {};

/**
 * One string, with its `{name}` slots filled.
 *
 * @param key The string's key in src/i18n/ui.ts.
 * @param vars The values for its slots.
 * @returns The string, or the key itself on a page without it, which stays readable.
 */
export const uiText = (
  key: ClientKey,
  vars: Readonly<Record<string, string | number>> = {},
): string => {
  const here = document.getElementById(CLIENT_STRINGS_ID);
  if (here !== block) {
    block = here;
    strings = JSON.parse(here?.textContent || "{}") as typeof strings;
  }
  return fillSlots(strings[key] ?? key, vars, true);
};
