// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Held facts (N-124). Content marks a guess as `⟦text⟧`, shown as written with an amber underline,
 * and a missing fact as `[confirm …]`, shown as a small amber tag. Inside tags and titles the marks
 * are dropped, so no attribute or preview ever shows them.
 *
 * held-guard: ignore-file (this module implements the marks; release.mjs skips it)
 *
 * @module
 */

import { useTranslations } from "../i18n/utils.ts";

const t = useTranslations();

/**
 * Both marks, as a fresh pattern for each use: group 1 is a guess's text; a `[confirm …]` match has
 * no group. A shared global pattern keeps its `lastIndex` between calls and can skip a match.
 */
export const heldPattern = (): RegExp => /⟦([^⟧]*)⟧|\s?\[confirm[^\]]*\]/g;

/** Whether text holds either mark. */
export const hasHeld = (text: string): boolean => heldPattern().test(text);

/**
 * Text for a double-quoted attribute. html.ts has the site's escaper, but it imports this module and
 * Astro's assets, which the Markdown plugin and the release scripts must not load.
 */
const attr = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Text with the marks removed: a guess keeps its words, a missing fact disappears. */
export const unmark = (text: string): string =>
  text.replace(heldPattern(), (_match, inner: string | undefined) =>
    inner === undefined ? "" : inner,
  );

/**
 * Turns the marks in page HTML into visible markers. Text between tags gets a marker; tag
 * attributes and the title get the plain words.
 *
 * @param html A page or part of one.
 * @returns The HTML with markers.
 */
export const markHeld = (html: string): string =>
  html
    .replace(/<title>[^<]*<\/title>/, unmark)
    .split(/(<[^>]*>)/)
    .map((part, i) =>
      i % 2
        ? unmark(part)
        : part.replace(heldPattern(), (match, inner: string | undefined) =>
            inner === undefined
              ? ` <span class="tbd tbd--ask">${match.trim()}</span>`
              : `<span class="tbd" title="${attr(t("held.title"))}">${inner}</span>`,
          ),
    )
    .join("");

/** One held mark found in a file. */
export interface HeldMark {
  /** The file, relative to the repo. */
  readonly file: string;
  /** 1-based line number. */
  readonly line: number;
  /** The mark as written. */
  readonly text: string;
  /** A guess shown as written, or a missing fact. */
  readonly kind: "guess" | "confirm";
}

/**
 * Lists every held mark in a file's text.
 *
 * @param file The file's name, for the report.
 * @param source The file's text.
 * @returns One entry per mark, in order.
 */
export const findHeld = (file: string, source: string): HeldMark[] =>
  source.split("\n").flatMap((text, i) =>
    [...text.matchAll(heldPattern())].map((m) => ({
      file,
      line: i + 1,
      text: m[0].trim(),
      kind: m[1] === undefined ? ("confirm" as const) : ("guess" as const),
    })),
  );
