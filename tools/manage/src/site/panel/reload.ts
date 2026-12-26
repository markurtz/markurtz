// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The field being typed in, across the site's reload. As the page goes, the panel keeps which field
 * had the focus (by its name, else its place on the screen), what it held, the caret and how far
 * the screen was scrolled; once the panel is back, it puts them back and types in the keys held
 * while the page loaded (keys.ts). It works for any field a row's editor draws, so long as it has a
 * name (a label, else aria-label) and follows React's input event.
 *
 * @module
 */

import { FIELD_KEY, HELD_KEYS, HOLD_MS, type HeldKey, STOP_HOLDING } from "../keys.ts";

/** Where the typing was as the page went. */
export interface FieldPlace {
  /** The page's address: the place is put back on the same page only. */
  readonly address: string;
  /** The field's name, its place among the fields of that name, and among the screen's fields. */
  readonly name: string;
  readonly nth: number;
  readonly index: number;
  readonly value: string;
  readonly start: number;
  readonly end: number;
  /** Whether it takes lines (a textarea), where Enter types a new line. */
  readonly lines: boolean;
  /** Whether it is a choice (a radio or a box), which takes the focus back and nothing more. */
  readonly choice?: boolean;
  /** How far the screen was scrolled. */
  readonly scroll: number;
  /** When it was kept (ms since 1970). */
  readonly at: number;
}

/** A field that takes typing. */
export type Field = HTMLInputElement | HTMLTextAreaElement;

/** Inputs that take a caret: text and its kin, not boxes, buttons or ranges. */
const TYPED = new Set(["text", "search", "url", "email", "tel", "password", ""]);

export const isField = (el: Element | null | undefined): el is Field =>
  el?.localName === "textarea" ||
  (el?.localName === "input" && TYPED.has((el as HTMLInputElement).type));

/**
 * A choice made with the keyboard or a click: a radio (a segmented control's option) or a box. It
 * keeps the focus across the reload its write brings, as a field does, with nothing to type back.
 */
const isChoice = (el: Element | null | undefined): el is HTMLInputElement =>
  el?.localName === "input" && ["radio", "checkbox"].includes((el as HTMLInputElement).type);

/** What keeps the focus across the reload: a field, or a choice. */
export const isKept = (el: Element | null | undefined): el is Field => isField(el) || isChoice(el);

/**
 * A field's name: its label's words, else its aria-label, else its name attribute. A radio's is
 * its group's with its own, as two groups may each offer "Yes".
 */
export const nameOf = (field: Field): string => {
  const own =
    field.labels?.[0]?.textContent?.trim() || field.getAttribute("aria-label") || field.name;
  const group = field.type === "radio" ? field.closest("[role=radiogroup]") : null;
  return group ? `${group.getAttribute("aria-label") ?? ""}: ${own}` : own;
};

/** The screen's fields and choices, in order. */
const fieldsOf = (screen: Element): Field[] =>
  [...screen.querySelectorAll("input, textarea")].filter(isKept);

/** The panel's screen in its root. */
const screenOf = (root: ShadowRoot): HTMLElement | null =>
  root.querySelector<HTMLElement>(".screen");

/** Where the typing is now, if a field on the panel's screen has the focus. */
export const placeOf = (root: ShadowRoot, address: string, now: number): FieldPlace | undefined => {
  const screen = screenOf(root);
  const at = root.activeElement;
  if (!screen || !isKept(at) || !screen.contains(at)) return undefined;
  const fields = fieldsOf(screen);
  const name = nameOf(at);
  return {
    address,
    name,
    nth: fields.filter((f) => nameOf(f) === name).indexOf(at),
    index: fields.indexOf(at),
    value: at.value,
    start: at.selectionStart ?? at.value.length,
    end: at.selectionEnd ?? at.value.length,
    lines: at.localName === "textarea",
    ...(isChoice(at) && { choice: true }),
    scroll: screen.scrollTop,
    at: now,
  };
};

export const keepField = (place: FieldPlace | undefined, store: Storage = sessionStorage): void => {
  if (place) store.setItem(FIELD_KEY, JSON.stringify(place));
  else store.removeItem(FIELD_KEY);
};

const isPlace = (v: unknown): v is FieldPlace => {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return (
    ["address", "name", "value"].every((k) => typeof p[k] === "string") &&
    ["nth", "index", "start", "end", "scroll", "at"].every((k) => typeof p[k] === "number") &&
    typeof p["lines"] === "boolean"
  );
};

/** The place kept as the page went, if it was kept just now (within HOLD_MS) on this page. */
export const readField = (
  address: string,
  store: Storage = sessionStorage,
  now: number = Date.now(),
): FieldPlace | undefined => {
  try {
    const kept: unknown = JSON.parse(store.getItem(FIELD_KEY) ?? "null");
    return isPlace(kept) && kept.address === address && now - kept.at <= HOLD_MS ? kept : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The field a kept place names, once the screen has drawn it: by name and its place among the
 * fields of that name (two gear groups both have a "Group name"), else by its place on the screen.
 */
export const fieldIn = (root: ShadowRoot, place: FieldPlace): Field | undefined => {
  const screen = screenOf(root);
  if (!screen) return undefined;
  const fields = fieldsOf(screen);
  const named = fields.filter((f) => nameOf(f) === place.name)[place.nth];
  // A choice only by its name: by its place, a screen still drawing may offer another field.
  if (named || place.choice) return named;
  return fields[place.index];
};

/** The page's global the held keys wait in. */
type Holding = Record<string, unknown>;

/** The keys held so far while the page loaded. */
const heldIn = (page: Holding): HeldKey[] => {
  const held = page[HELD_KEYS];
  return Array.isArray(held) ? held.filter((k): k is string => typeof k === "string") : [];
};

/** Takes the keys held while the page loaded, and stops holding more. */
export const takeHeld = (win: object = globalThis): HeldKey[] => {
  const page = win as Holding;
  const stop = page[STOP_HOLDING];
  if (typeof stop === "function") (stop as () => void)();
  const held = heldIn(page);
  delete page[HELD_KEYS];
  return held;
};

/** Words, a caret and a selection's end. */
interface Typed {
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

/** What keys do to words at a caret: words, Enter (a new line where lines go) and Backspace. */
export const typed = (was: Typed, keys: readonly HeldKey[], lines: boolean): Typed => {
  let { value, start, end } = was;
  const put = (text: string, from: number, to: number): void => {
    value = value.slice(0, from) + text + value.slice(to);
    start = end = from + text.length;
  };
  for (const key of keys) {
    if (key === "Backspace") {
      if (start !== end) put("", start, end);
      // A whole character goes, though it takes two units (an emoji, say): half of one is none.
      else if (start > 0)
        put("", start - (Array.from(value.slice(0, start)).at(-1)?.length ?? 1), start);
    } else if (key === "Enter") {
      if (lines) put("\n", start, end);
    } else put(key, start, end);
  }
  return { value, start, end };
};

/** Sets a field's words as typing would, so React hears it (its own setter is passed by). */
const setValue = (field: Field, value: string): void => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(field, value);
};

/**
 * Puts the caret in a field. Some kinds of input (an email's) take typing but refuse a caret set
 * from a script: theirs stays where the browser leaves it, and the words still go in.
 */
const caretTo = (field: Field, start: number, end: number): void => {
  try {
    field.setSelectionRange(start, end);
  } catch {
    // No caret to set.
  }
};

/** Types the held keys at the caret, as typed() does. */
export const typeInto = (field: Field, keys: readonly HeldKey[]): void => {
  if (keys.length === 0) return;
  const start = field.selectionStart ?? field.value.length;
  const now = typed(
    { value: field.value, start, end: field.selectionEnd ?? start },
    keys,
    field.localName === "textarea",
  );
  setValue(field, now.value);
  caretTo(field, now.start, now.end);
};

/**
 * Puts the typing back in its field: the words it held (when the drawn field holds others), the
 * caret, the screen's scroll and the keys held since; React hears one input. False if no field.
 */
export const putBack = (root: ShadowRoot, place: FieldPlace, held: readonly HeldKey[]): boolean => {
  const field = fieldIn(root, place);
  if (!field) return false;
  const screen = screenOf(root);
  if (isChoice(field)) {
    field.focus({ preventScroll: true });
    if (screen) screen.scrollTop = place.scroll;
    return true;
  }
  const was = field.value;
  if (field.value !== place.value) setValue(field, place.value);
  field.focus({ preventScroll: true });
  caretTo(
    field,
    Math.min(place.start, field.value.length),
    Math.min(place.end, field.value.length),
  );
  if (screen) screen.scrollTop = place.scroll;
  typeInto(field, held);
  if (field.value !== was) field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
};
