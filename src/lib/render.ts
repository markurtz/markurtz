// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The finishing passes the mock's build ran over every page, so the HTML matches it: held marks
 * become markers, and every cover, door, hero and edge picture becomes a page-art host that the art
 * runtime fills (build six, 2026-11-24). Also picks the art scripts a page needs.
 *
 * @module
 */

import { markHeld } from "./held";

/**
 * Wraps each art picture in a page-art host; the still inside shows until the runtime draws.
 * Edge pictures loop like page tops; every other picture is a card and follows the pointer.
 */
export const artHosts = (html: string): string =>
  html.replace(
    /<img\b([^>]*?)\bsrc="((?:[^"]*\/)?media\/art\/(?:covers|heroes|edge)\/([a-z0-9-]+?)(?:-\d)?\.svg)"([^>]*)>/g,
    (_m, pre: string, src: string, subject: string, post: string) => {
      const all = `${pre}${post}`;
      const cls = /\bclass="([^"]*)"/.exec(all);
      const rest = all.replace(/\s*\bclass="[^"]*"/, "");
      const edge = /\bedge-art\b/.test(cls?.[1] ?? "");
      const still = src.replace(/-\d\.svg$/, ".svg");
      const size = /\swidth="\d+" height="\d+"/.exec(rest)?.[0] ?? "";
      return `<div class="${cls ? `${cls[1]} ` : ""}art page-art" data-page-art="${subject}"${
        edge
          ? ' data-page-art-aspect="2" data-page-art-once'
          : ' data-page-art-mode="hover" data-page-art-aspect="1.6667"'
      }><img src="${still}"${size} alt=""${/loading="lazy"/.test(rest) ? ' loading="lazy"' : ""}></div>`;
    },
  );

/** Runs every finishing pass over a page's HTML. */
export const finish = (html: string): string => artHosts(markHeld(html));

/** The art subjects a page shows, so it loads only their scripts. */
export const artSubjects = (html: string): string[] => [
  ...new Set(
    [...html.matchAll(/data-(?:page-art|sc-hand)="([a-z0-9-]+)"/g)].map((m) => m[1] as string),
  ),
];
