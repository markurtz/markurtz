// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's own state: which screen it shows and how the last write went (its width is
 * kit/dock.ts's). The site reloads as its files change, so what the panel must keep across a
 * reload is saved in the browser: whether it is open, and while the same page is shown,
 * its screen, the field being typed in and any words not written yet (sessionStorage).
 *
 * @module
 */

import { OPEN_KEY } from "../docked.ts";

/** Which screen the panel shows. It is never more than two steps deep. */
export type Screen =
  | { readonly name: "page" }
  | { readonly name: "row"; readonly row: string }
  | { readonly name: "search" }
  /** A screen of the head's menu, or one a part of the foot opens, by its id. */
  | { readonly name: "tool"; readonly tool: string };

/** How the page's file stands. */
export type Status =
  | { readonly kind: "idle" }
  | { readonly kind: "saving" }
  | { readonly kind: "saved" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "clash" };

/** What a field was in the middle of when the page reloaded. */
export interface Typing {
  /** The field's name on its screen. */
  readonly field: string;
  readonly start: number;
  readonly end: number;
  /** Words typed but not written yet; none when everything was written. */
  readonly unsaved?: string;
  /** When the unsaved words were kept (ms since 1970): they carry over a reload only. */
  readonly kept?: number;
}

/**
 * How long unsaved words carry over, in ms: across the site's reload after a write, not to a later
 * visit (leaving the page writes them, or they are given up).
 */
export const RELOAD_MS = 10_000;

/** Where the panel was on a page, kept while the same page is shown. */
export interface Place {
  readonly address: string;
  readonly screen: Screen;
  readonly typing?: Typing;
}

/** The step back from a screen: the page's list, or nothing from the list itself. */
export const backOf = (screen: Screen): Screen | undefined =>
  screen.name === "page" ? undefined : { name: "page" };

const PLACE_KEY = "manage:place";

/** Reads JSON a key holds, or undefined for none or a broken one. */
const readKey = (store: Storage, key: string): unknown => {
  try {
    const text = store.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether the panel was open, so a reload or the next page opens it again. */
export const readOpen = (store: Storage = sessionStorage): boolean =>
  readKey(store, OPEN_KEY) === true;

export const keepOpen = (open: boolean, store: Storage = sessionStorage): void =>
  store.setItem(OPEN_KEY, JSON.stringify(open));

/** A kept screen, if it is one the panel has. */
const screenOf = (v: unknown): Screen | undefined => {
  if (!isRecord(v)) return undefined;
  if (v["name"] === "page" || v["name"] === "search") return { name: v["name"] };
  if (v["name"] === "row" && typeof v["row"] === "string") return { name: "row", row: v["row"] };
  if (v["name"] === "tool" && typeof v["tool"] === "string")
    return { name: "tool", tool: v["tool"] };
  return undefined;
};

/** A kept field's place, if it is whole, with its unsaved words if they were kept just now. */
const typingOf = (v: unknown, now: number): Typing | undefined => {
  if (!isRecord(v) || typeof v["field"] !== "string") return undefined;
  const { field, start, end, unsaved, kept } = v;
  if (typeof start !== "number" || typeof end !== "number") return undefined;
  const fresh = typeof unsaved === "string" && typeof kept === "number" && now - kept <= RELOAD_MS;
  return { field, start, end, ...(fresh ? { unsaved, kept } : {}) };
};

/**
 * Where the panel was on this page: its screen and field, or the page's list when the site now
 * shows another page (or nothing was kept).
 */
export const readPlace = (
  address: string,
  store: Storage = sessionStorage,
  now: number = Date.now(),
): Place => {
  const kept = readKey(store, PLACE_KEY);
  const screen =
    isRecord(kept) && kept["address"] === address ? screenOf(kept["screen"]) : undefined;
  if (!screen || !isRecord(kept)) return { address, screen: { name: "page" } };
  const typing = typingOf(kept["typing"], now);
  return { address, screen, ...(typing ? { typing } : {}) };
};

export const keepPlace = (place: Place, store: Storage = sessionStorage): void =>
  store.setItem(PLACE_KEY, JSON.stringify(place));

/** Forgets the place kept: the panel next opens on the page's own screen. */
export const forgetPlace = (store: Storage = sessionStorage): void => store.removeItem(PLACE_KEY);
