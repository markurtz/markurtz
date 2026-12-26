// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the dock keeps in this browser: the recipes and guides in it, each one's step, the timers
 * started, a guide's ticked materials and a recipe's choices on its own page.
 *
 * @module
 */

import type { CookRecipe } from "../lib/cook-data";
import type { System } from "../lib/recipe-units";

/** The recipes in the dock: their slugs, in the order they were added. */
export const SET_KEY = "cook.set";
/** Each recipe in the dock, as its page carried it, by slug. */
export const DATA_KEY = "cook.recipes";
/** Each recipe's current step in the dock, by slug. */
export const AT_KEY = "cook.at";
/** Every timer started, by id: what it times and when it ends. */
export const TIMERS_KEY = "cook.timers";
/** What each guide's checklists have ticked, by slug: `<step>:m<material>`. Tools are not ticked. */
export const TICKS_KEY = "cook.ticks";

/**
 * What this visit wrote, for when the browser won't store it (a private window, a full store): the
 * dock and its timers then still work until the page is left. Only the keys it couldn't save are
 * read from here; the rest still come from the store, as saved or as another tab changed them.
 */
const kept = new Map<string, string>();
const unsaved = new Set<string>();

/**
 * A saved value's text, from the store, or from this visit's own writes where the store wouldn't
 * keep it. The recipe page keeps its choices through this too, so the dock sees them either way.
 */
const storedText = (key: string): string | null => {
  if (!unsaved.has(key))
    try {
      return localStorage.getItem(key);
    } catch {
      // A store that won't even read: only this visit's own writes are left.
    }
  return kept.get(key) ?? null;
};
export const read = <T>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(storedText(key) ?? "null") as unknown;
    // A list where a table belongs, or a table where a list does, is as unreadable as no value.
    return v === null ||
      typeof v !== typeof fallback ||
      Array.isArray(v) !== Array.isArray(fallback)
      ? fallback
      : (v as T);
  } catch {
    return fallback;
  }
};
/** Saves a value as JSON: in the store, or for this visit where the store won't keep it. */
export const store = (key: string, value: unknown): void => {
  const text = JSON.stringify(value);
  kept.set(key, text);
  try {
    localStorage.setItem(key, text);
    unsaved.delete(key);
  } catch {
    unsaved.add(key);
  }
};

/** The dock's slugs. */
export const readSet = (): string[] => {
  const v = read<unknown>(SET_KEY, []);
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
};

/** A kept recipe the dock can show: one an older or broken copy left half-made is dropped. */
const isCookRecipe = (r: unknown): r is CookRecipe => {
  const v = r as Partial<Record<keyof CookRecipe, unknown>> | null;
  return (
    typeof v === "object" &&
    v !== null &&
    typeof v.slug === "string" &&
    typeof v.title === "string" &&
    Array.isArray(v.steps) &&
    Array.isArray(v.ingredients) &&
    Array.isArray(v.swaps) &&
    typeof v.weights === "object" &&
    v.weights !== null
  );
};

const readData = (): Record<string, CookRecipe> =>
  Object.fromEntries(
    Object.entries(read<Record<string, unknown>>(DATA_KEY, {})).filter(([, r]) => isCookRecipe(r)),
  ) as Record<string, CookRecipe>;
export const readAt = (): Record<string, number> => read<Record<string, number>>(AT_KEY, {});
export const readTicks = (): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(read<Record<string, unknown>>(TICKS_KEY, {})).flatMap(([k, v]) =>
      Array.isArray(v) ? [[k, v.filter((x): x is string => typeof x === "string")]] : [],
    ),
  );

/** One timer: what it times, such as "Chili, step 3", and when it ends. */
export interface Timer {
  readonly what: string;
  readonly end: number;
}

/** Every timer, by id, with anything unreadable left out. */
export const readTimers = (): Record<string, Timer> =>
  Object.fromEntries(
    Object.entries(read<Record<string, unknown>>(TIMERS_KEY, {})).filter(
      ([, t]) =>
        typeof t === "object" &&
        t !== null &&
        typeof (t as Timer).what === "string" &&
        typeof (t as Timer).end === "number",
    ),
  ) as Record<string, Timer>;

/** The id of a recipe's timer, counted across all its steps as its page counts them. */
export const timerId = (slug: string, k: number): string => `${slug}-t${k}`;

/**
 * Whether a timer is one of a recipe's: its id is the slug, "-t" and a number, so "chili" doesn't
 * claim "chili-tacos"'s timers.
 *
 * @param slug The recipe's slug.
 * @param id The timer's id.
 */
export const timerOf = (slug: string, id: string): boolean =>
  id.startsWith(`${slug}-t`) && /^\d+$/.test(id.slice(slug.length + 2));

/** The recipes in the dock, in the order they were added. */
export const dockRecipes = (): CookRecipe[] => {
  const data = readData();
  return readSet().flatMap((s) => (data[s] ? [data[s]] : []));
};

/** Keeps a recipe's latest copy, so the dock shows it as its page is now. */
export const remember = (r: CookRecipe): void => store(DATA_KEY, { ...readData(), [r.slug]: r });

/** Puts a recipe in the dock, last, unless it is already there. */
export const addToDock = (r: CookRecipe): void => {
  remember(r);
  const set = readSet();
  if (!set.includes(r.slug)) store(SET_KEY, [...set, r.slug]);
};

/** Takes a recipe out of the dock, with its step and its timers. */
export const removeFromDock = (slug: string): void => {
  store(
    SET_KEY,
    readSet().filter((s) => s !== slug),
  );
  const data = readData();
  delete data[slug];
  store(DATA_KEY, data);
  const at = readAt();
  delete at[slug];
  store(AT_KEY, at);
  const ticks = readTicks();
  delete ticks[slug];
  store(TICKS_KEY, ticks);
  store(
    TIMERS_KEY,
    Object.fromEntries(Object.entries(readTimers()).filter(([id]) => !timerOf(slug, id))),
  );
};

/** Empties the dock: every recipe, step, timer and checklist. */
export const clearDock = (): void => {
  for (const key of [SET_KEY, DATA_KEY, AT_KEY, TIMERS_KEY, TICKS_KEY])
    store(key, key === SET_KEY ? [] : {});
};

/** A recipe's choices as its page saved them: scale, units and swaps. */
export interface Choices {
  readonly scale: number;
  readonly system: System;
  readonly swaps: Readonly<Record<string, number>>;
}

/**
 * A recipe's saved choices, from the `recipe.<slug>` key its page writes, with anything missing or
 * unreadable at 1×, US units and no swaps.
 */
export const choicesOf = (slug: string): Choices => {
  const v = read<Partial<Record<keyof Choices, unknown>>>(`recipe.${slug}`, {});
  const scale = Number(v.scale);
  return {
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    system: v.system === "metric" ? "metric" : "us",
    swaps:
      v.swaps && typeof v.swaps === "object" && !Array.isArray(v.swaps)
        ? Object.fromEntries(
            Object.entries(v.swaps).filter(([, n]) => typeof n === "number" && Number.isInteger(n)),
          )
        : {},
  };
};

/** Forgets what this visit kept for a browser that stores nothing (for tests). */
export const resetStore = (): void => {
  kept.clear();
  unsaved.clear();
};
