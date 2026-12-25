// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A screen's open box kept across the site's reload: each write redraws the page and the panel
 * with it, so a box left open (Choose covers, Pick by hand, Add a rule) stays open for the next
 * pick instead of closing after every one.
 *
 * @module
 */

import { type RefObject, useLayoutEffect, useRef, useState } from "react";

/** Where a kept value lives in sessionStorage. */
const keyOf = (key: string): string => `manage:kept:${key}`;

/** Reads a kept value, or the given one when none is kept or it can't be read. */
export const readKept = <T>(key: string, initial: T, store: Storage = sessionStorage): T => {
  try {
    const raw = store.getItem(keyOf(key));
    return raw === null ? initial : (JSON.parse(raw) as T);
  } catch {
    return initial;
  }
};

/** Where a row's screen keeps that Remove was asked, so a card's menu can open it asking. */
export const removingKey = (address: string, row: string): string => `${address}#${row}:removing`;

/**
 * Writes a kept value, or takes it away when it is undefined. A browser that refuses the write
 * (storage full or switched off) only loses what a reload would have kept: the screen goes on.
 */
const store = (key: string, value: unknown): void => {
  try {
    if (value === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing kept: the screen's own state still holds the value until the reload.
  }
};

/** Keeps a value for a screen not drawn yet, such as Remove asked from a card's menu. */
export const keep = <T>(key: string, value: T): void => store(keyOf(key), value);

/**
 * A value of a screen's state, kept across the site's reload under a key: the page and the row.
 * Drawn again under another key (another row's screen in this one's place), it is that key's
 * value, never the first one's.
 */
export const useKept = <T>(key: string, initial: T): [T, (next: T) => void] => {
  const [kept, setKept] = useState(() => ({ key, value: readKept(key, initial) }));
  const value = kept.key === key ? kept.value : readKept(key, initial);
  const set = (next: T): void => {
    setKept({ key, value: next });
    store(keyOf(key), next === initial ? undefined : next);
  };
  return [value, set];
};

/** Where the focus goes back to after the reload a write brings: its name and when it was kept. */
const FOCUS_KEY = "manage:kept:focus";

/** How long a kept focus waits for the reload (ms). */
const FOCUS_MS = 10_000;

/** A kept focus: its name, when it was kept, and when a screen drawn after the reload took it. */
interface Kept {
  readonly name?: string;
  readonly at?: number;
  readonly used?: number;
}

/** How long a focus taken after the reload holds off the screen's heading (ms). */
const HELD_MS = 3000;

/**
 * Whether a kept focus is on its way, or was just taken: a screen's heading then leaves the focus
 * where it is.
 */
export const focusHeld = (now = Date.now()): boolean => {
  const kept = readKept<Kept>("focus", {});
  return kept.used === undefined ? now - (kept.at ?? 0) <= FOCUS_MS : now - kept.used <= HELD_MS;
};

/** Lets a kept focus go: the panel steps to another screen, whose heading takes the focus. */
export const dropFocus = (): void => store(FOCUS_KEY, undefined);

/**
 * Keeps where the focus goes once the site reloads after a write: a button that went away with
 * the step it did (a rule added, a chip taken off, a card hidden) hands it to one that stays.
 */
export const keepFocus = (name: string, now = Date.now()): void =>
  store(FOCUS_KEY, { name, at: now });

/**
 * Takes a kept focus as the screen is drawn again after the reload: the first of `which` in the
 * box the ref holds, when the focus kept is this name's. Drawn while the step is still on its way, it
 * takes it at once too. Either way it takes it once: a later draw of the same screen leaves the
 * focus where the person has moved it since.
 */
export const useFocusBack = <T extends HTMLElement>(
  name: string,
  which = "button",
): RefObject<T | null> => {
  const ref = useRef<T>(null);
  const drawn = useRef(false);
  // The kept focus this screen has taken already, by when it was kept.
  const taken = useRef<number>(undefined);
  useLayoutEffect(() => {
    const first = !drawn.current;
    drawn.current = true;
    const kept = readKept<Kept>("focus", {});
    if (kept.name !== name || kept.used !== undefined || Date.now() - (kept.at ?? 0) > FOCUS_MS)
      return;
    if (taken.current === kept.at) return;
    const el = ref.current?.querySelector<HTMLElement>(which);
    if (!el) return;
    // Never from a field being typed in or a choice just made: those keep it.
    const root = el.getRootNode() as Document | ShadowRoot;
    const at = root.activeElement;
    if (at && ["input", "textarea", "select"].includes(at.localName)) return;
    el.focus({ preventScroll: true });
    taken.current = kept.at;
    // The screen drawn anew after the reload uses it up; until then it holds for that one. Used, it
    // still keeps the screen's heading from taking the focus as the rest of the screen comes in.
    if (first) store(FOCUS_KEY, { ...kept, used: Date.now() });
  });
  return ref;
};

/** Hands the focus to a box's first of `which` now, and again after the reload: see useFocusBack. */
export const focusBack = (name: string, box: HTMLElement | null, which = "button"): void => {
  keepFocus(name);
  box?.querySelector<HTMLElement>(which)?.focus({ preventScroll: true });
};
