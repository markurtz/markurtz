// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A screen of the picture workspace's own (Folders, Save originals, Send): its heading takes the
 * focus as it opens, and Escape inside it steps back before it reaches the panel. And the row that
 * had the focus as the site's page went, which takes it again once the pictures are back.
 *
 * @module
 */

import { type RefObject, useEffect, useRef } from "react";

/**
 * A screen of the row: its heading takes the focus as it opens, and Escape inside it steps back
 * to the views, never reaching the panel (which would leave Pictures).
 */
export const useScreen = (onBack: () => void): RefObject<HTMLHeadingElement | null> => {
  const heading = useRef<HTMLHeadingElement>(null);
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useEffect(() => {
    const h = heading.current;
    h?.focus({ preventScroll: false });
    const section = h?.closest("section");
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      back.current();
    };
    section?.addEventListener("keydown", escape);
    return () => section?.removeEventListener("keydown", escape);
  }, []);
  return heading;
};

/** Where the row with the focus is kept as the page goes (sessionStorage). */
export const ROW_KEY = "manage:picture-row";

/** How long a kept row is good for: a reload's time, not a later visit's. */
const ROW_MS = 15_000;

/**
 * Keeps the picture whose row has the focus as the page goes, if one has. A field being typed in
 * is the panel's own to keep, so it is left alone.
 */
export const keepRow = (
  album: string,
  root: HTMLElement | null,
  store: Storage = sessionStorage,
  now: number = Date.now(),
): void => {
  const at = (root?.getRootNode() as Document | ShadowRoot | undefined)?.activeElement;
  const row = at && root?.contains(at) ? at.closest("[data-row]") : null;
  const id = at?.matches("input:not([type=checkbox]), textarea")
    ? undefined
    : row?.querySelector<HTMLElement>("[data-focus]")?.dataset["focus"];
  try {
    if (id) store.setItem(ROW_KEY, JSON.stringify({ album, id, at: now }));
    else store.removeItem(ROW_KEY);
  } catch {
    // Storage that can't be written: the row just isn't kept.
  }
};

/** The picture whose row had the focus as this album's page went just now. */
export const keptRow = (
  album: string,
  store: Storage = sessionStorage,
  now: number = Date.now(),
): string | undefined => {
  try {
    const kept = JSON.parse(store.getItem(ROW_KEY) ?? "null") as {
      album?: unknown;
      id?: unknown;
      at?: unknown;
    } | null;
    return kept?.album === album &&
      typeof kept.id === "string" &&
      typeof kept.at === "number" &&
      now - kept.at <= ROW_MS
      ? kept.id
      : undefined;
  } catch {
    return undefined;
  }
};

/** Forgets the kept row, once it has the focus again. */
export const dropRow = (store: Storage = sessionStorage): void => {
  try {
    store.removeItem(ROW_KEY);
  } catch {
    // Storage that can't be written: nothing was kept to forget.
  }
};
