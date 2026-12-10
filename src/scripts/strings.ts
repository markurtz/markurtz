// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The interface strings a browser script writes (test pass N-053), read from the page's JSON block
 * so the words stay in src/i18n/ui.ts.
 *
 * @module
 */

import { CLIENT_STRINGS_ID, type ClientKey } from "../i18n/ui";

/** Each script string by key, read once from the page. */
let strings: Partial<Record<ClientKey, string>> | undefined;

/** Forgets the strings read, so the next call reads the page again (for tests). */
export const resetStrings = (): void => {
  strings = undefined;
};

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
  strings ??= JSON.parse(
    document.getElementById(CLIENT_STRINGS_ID)?.textContent || "{}",
  ) as Partial<Record<ClientKey, string>>;
  return (strings[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
};
