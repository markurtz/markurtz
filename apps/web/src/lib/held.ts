// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Held facts. Content marks a guess as `⟦text⟧`, shown as written with an amber underline,
 * and a missing fact as `[confirm …]`, shown as a small amber tag. Inside tags and titles the marks
 * are dropped, so no attribute or preview ever shows them.
 *
 * held-guard: ignore-file (this module implements the marks; release.mjs skips it)
 *
 * @module
 */

import { useTranslations } from "../i18n/utils.ts";
import { esc } from "./escape.ts";

const t = useTranslations();

/**
 * Both marks, as a fresh pattern for each use: group 1 is a guess's text; a `[confirm …]` match has
 * no group. A shared global pattern keeps its `lastIndex` between calls and can skip a match.
 */
export const heldPattern = (): RegExp => /⟦([^⟧]*)⟧|\s?\[confirm[^\]]*\]/g;

/** Whether text holds either mark. */
export const hasHeld = (text: string): boolean => heldPattern().test(text);

/** Text with the marks removed: a guess keeps its words, a missing fact disappears. */
export const unmark = (text: string): string =>
  text.replace(heldPattern(), (_match, inner: string | undefined) =>
    inner === undefined ? "" : inner,
  );

/** A tag that opens or closes a script or a style, whose text is code and not the page's words. */
const CODE_TAG = /^<(\/?)(?:script|style)\b/i;

/**
 * Turns the marks in page HTML into visible markers. Text between tags gets a marker; tag
 * attributes and the title get the plain words; a script's or a style's text is left as it is. A
 * mark holds words alone: one that wraps a tag is not drawn as one.
 *
 * @param html A page or part of one.
 * @returns The HTML with markers.
 */
export const markHeld = (html: string): string => {
  let code = false;
  return html
    .replace(/<title>[^<]*<\/title>/, unmark)
    .split(/(<[^>]*>)/)
    .map((part, i) => {
      if (i % 2) {
        const tag = CODE_TAG.exec(part);
        if (tag) code = tag[1] === "";
        return unmark(part);
      }
      if (code) return part;
      return part.replace(heldPattern(), (match, inner: string | undefined) => {
        if (inner !== undefined)
          return `<span class="tbd" title="${esc(t("held.title"))}">${inner}</span>`;
        // A missing fact keeps the space that was in front of it, and gains none of its own.
        const mark = match.trimStart();
        return `${match.slice(0, match.length - mark.length)}<span class="tbd tbd--ask">${mark}</span>`;
      });
    })
    .join("");
};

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
