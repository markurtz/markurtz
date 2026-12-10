// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The parts of a built page that browser scripts read, for tests that run them in jsdom or a
// browser (test pass N-035, N-053).
import { CLIENT_KEYS, CLIENT_STRINGS_ID } from "../../src/i18n/ui";
import { useTranslations } from "../../src/i18n/utils";

const t = useTranslations();

/** The JSON block Base.astro writes: the strings the browser scripts show, by key. */
export const clientStrings = (): Record<string, string> =>
  Object.fromEntries(CLIENT_KEYS.map((key) => [key, t(key)]));

/** Puts the strings block in the page's head, replacing any already there. */
export const addClientStrings = (): void => {
  document.getElementById(CLIENT_STRINGS_ID)?.remove();
  const block = document.createElement("script");
  block.type = "application/json";
  block.id = CLIENT_STRINGS_ID;
  block.textContent = JSON.stringify(clientStrings());
  document.head.append(block);
};
