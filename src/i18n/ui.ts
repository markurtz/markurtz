// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Interface strings, keyed by language, as Astro's i18n recipe sets them out. English is the only
 * language and the default; a second one adds its keys here and falls back to English for the rest.
 * Held facts use the same two marks as content/.
 *
 * @module
 */

/** The languages the site has, by code, with their names. */
export const languages = { en: "English" } as const;

/** One language's code. */
export type Lang = keyof typeof languages;

/** The language pages are in when nothing says otherwise. */
export const defaultLang: Lang = "en";

/** Every interface string, by language. English has every key. */
export const ui = {
  en: {
    "site.description":
      "Mark Kurtz makes large language models smaller, faster and cheaper to run. He builds furniture from ⟦raw lumber⟧ and photographs far-off places.",
    "nav.professional": "Professional",
    "nav.workshop": "Workshop",
    "nav.studio": "Studio",
    "nav.blog": "Blog",
    "nav.about": "About",
    "nav.uses": "Uses",
    "nav.colophon": "Colophon",
    "nav.privacy": "Privacy",
    "nav.accessibility": "Accessibility",
    "nav.rss": "RSS feed",
    "stats.stars": "GitHub stars",
    "stats.papers": "papers, cited 811 times",
    "stats.patents": "patent filings",
    "stats.talks": "recorded talks",
  },
} as const;

/** One interface string's key. */
export type UiKey = keyof (typeof ui)[typeof defaultLang];
