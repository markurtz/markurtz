// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The translation helper from Astro's i18n recipe: `useTranslations(lang)` returns a `t(key)` that
 * reads the language's string and falls back to English.
 *
 * @module
 */

import { defaultLang, ui, type Lang, type UiKey } from "./ui.ts";

/** The language a value names, or the default one. */
export const langOf = (value: string | undefined): Lang =>
  value !== undefined && value in ui ? (value as Lang) : defaultLang;

/**
 * The strings of one language.
 *
 * @param lang The language, such as `Astro.currentLocale`.
 * @returns `t(key)`: the string in that language, or in English when it has none.
 */
export const useTranslations =
  (lang: Lang = defaultLang) =>
  (key: UiKey): string =>
    (ui[lang] as Partial<Record<UiKey, string>>)[key] ?? ui[defaultLang][key];
