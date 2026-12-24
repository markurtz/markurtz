// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A screen's open box kept across the site's reload: each write redraws the page and the panel
 * with it, so a box left open (Choose covers, Pick by hand, Add a rule) stays open for the next
 * pick instead of closing after every one.
 *
 * @module
 */

import { useState } from "react";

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

/** A value of a screen's state, kept across the site's reload under a key: the page and the row. */
export const useKept = <T>(key: string, initial: T): [T, (next: T) => void] => {
  const [value, setValue] = useState<T>(() => readKept(key, initial));
  const set = (next: T): void => {
    setValue(next);
    if (next === initial) sessionStorage.removeItem(keyOf(key));
    else sessionStorage.setItem(keyOf(key), JSON.stringify(next));
  };
  return [value, set];
};
