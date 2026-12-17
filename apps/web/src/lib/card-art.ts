// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The animated drawings a card shows when its record has no picture of its own: three for each
 * kind of card, taken in turn so cards side by side never show the same one. Albums with nothing
 * posted yet, films with no file and project pages with no photo have coming-soon sets of their own.
 *
 * @module
 */

import { COMING_SOON, content } from "./content";

/** Each kind's three drawings (page-art subjects), in the order they take turns. */
export const CARD_ART = {
  paper: ["paper-curve", "paper-columns", "paper-journal"],
  patent: ["patent-gear", "patent-bulb", "patent-diagram"],
  talk: ["talk-podium", "talk-mic", "talk-audience"],
  software: ["sw-install", "sw-package", "sw-branch"],
  woodworking: ["ww-plane", "ww-clamp", "ww-chisel"],
  "3d-printing": ["p3-printer", "p3-part", "p3-spool"],
  electronics: ["el-board", "el-breadboard", "el-scope"],
  photo: ["ph-frame", "ph-instant", "ph-view"],
  experiment: ["ex-magnet", "ex-plot", "ex-cradle"],
  explainer: ["xp-flow", "xp-book", "xp-puzzle"],
  note: ["nt-check", "nt-high", "nt-tape"],
  post: ["post-text", "post-code", "post-photo"],
  album: ["alb-stack", "alb-sea", "alb-city"],
  film: ["film-play", "film-phone", "film-cap"],
  plan: ["proj-plan", "proj-box", "proj-bracket"],
} as const;

/** A kind of card with drawings of its own. */
export type PlaceholderSet = keyof typeof CARD_ART;

/**
 * The drawing for the card at a place in a row.
 *
 * @param set The kind of card.
 * @param i The card's place, counted from 0.
 */
export const placeholder = (set: PlaceholderSet, i: number): string =>
  CARD_ART[set][i % 3] as string;

/**
 * Which drawing each card without a picture shows, taking turns in the order the cards sit on the
 * page, so cards side by side show different ones.
 *
 * @param keys The cards without a picture, in page order.
 * @param set The kind of card, or a way to tell it from the key.
 * @returns Each card's drawing, by its key.
 */
export const placeholderTurns = (
  keys: readonly string[],
  set: PlaceholderSet | ((key: string) => PlaceholderSet),
): Map<string, string> => {
  const seen = new Map<PlaceholderSet, number>();
  return new Map(
    keys.map((key) => {
      const s = typeof set === "function" ? set(key) : set;
      const n = seen.get(s) ?? 0;
      seen.set(s, n + 1);
      return [key, placeholder(s, n)];
    }),
  );
};

/**
 * The drawing an album with nothing posted yet shows, on its card and at the top of its page: one
 * of the album set's three, taking turns in Studio's order.
 *
 * @param slug The album's slug.
 */
export const albumArt = (slug: string): string =>
  placeholderTurns(
    content.studio
      .filter((s) => s.photos.length === 1 && s.photos[0] === COMING_SOON)
      .map((s) => s.slug),
    "album",
  ).get(slug) ?? placeholder("album", 0);

/** A Lab project type's drawings; a type with none of its own takes woodworking's. */
export const projectSet = (type: string): PlaceholderSet =>
  type === "3d-printing" || type === "electronics" ? type : "woodworking";

/** The research drawings: patents have their own; papers and reports share the paper set. */
export const researchSet = (kind: string): PlaceholderSet =>
  kind === "Patent" ? "patent" : "paper";

/**
 * Whether a picture key shows a picture of its own: a video's thumbnail or an uploaded photo, not
 * the drawing that stands in until one is uploaded.
 *
 * @param key The record's picture, if any.
 */
export const ownPicture = (key: string | null | undefined): key is string =>
  Boolean(key) &&
  ((key as string).startsWith("yt-") ||
    content.media.images.some((m) => m.key === key && !m.placeholder));
