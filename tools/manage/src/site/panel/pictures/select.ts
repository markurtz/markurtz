// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Selecting pictures, by row as a file list does: a click selects a row alone, ⇧-click the run
 * from the last one clicked, ⌘-click (Ctrl on other systems) adds or takes one away. A tick never
 * selects: it only says whether a picture goes on the site. Space on a row does what a click does.
 *
 * Each row is one stop for Tab; the arrows step from row to row, and → and ← through what a row
 * holds, so a long list is quick to cross by keyboard.
 *
 * @module
 */

import { type RefObject, useLayoutEffect, useRef } from "react";

/** How a click picked a row: alone, the run from the last, or one more. */
export interface How {
  readonly range: boolean;
  readonly add: boolean;
}

/** A click or a key's modifiers as a pick. */
export const howOf = (e: {
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
}): How => ({ range: e.shiftKey, add: e.metaKey || e.ctrlKey });

/**
 * The selection after a row is picked. Alone, it is that row (or nothing, picked again when it
 * was all that was selected); one more toggles it; the run takes every row from the last picked,
 * added to the selection with ⌘ too, else in its place.
 */
export const picked = (
  selected: ReadonlySet<string>,
  id: string,
  order: readonly string[],
  how: How,
  last: string | undefined,
): Set<string> => {
  if (how.range && last !== undefined && last !== id) {
    const a = order.indexOf(last);
    const b = order.indexOf(id);
    if (a >= 0 && b >= 0) {
      const run = order.slice(Math.min(a, b), Math.max(a, b) + 1);
      return new Set(how.add ? [...selected, ...run] : run);
    }
  }
  if (how.add || how.range) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }
  return selected.size === 1 && selected.has(id) ? new Set() : new Set([id]);
};

/** Whether a click landed on something of its own to press or type in, not on the row. */
export const onControl = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest(
    "button, input, textarea, select, a, label, summary, [contenteditable], [role=button], [role=menuitem]",
  ) !== null;

/** What can take the focus inside a row. */
const FOCUSABLE =
  "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([data-row])";

/** Whether a key is typed into a box: the arrows move its caret, not the focus. */
const typing = (el: Element): boolean =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(el.type));

/**
 * Makes each row of a list one stop for Tab, with the arrows inside: ↓ and ↑ step between rows
 * (from a row, or from something in one that isn't a text box), → and ← through what a row holds,
 * and Escape inside a row takes the focus back to it. Rows come and go as the list is scrolled:
 * each new one is made a stop as it is drawn.
 */
export const useRowKeys = (box: RefObject<HTMLElement | null>): void => {
  // The list's element changes as the list changes shape (a table at Wide, rows when narrow):
  // what is attached follows the element drawn now, and is attached once for each.
  const was = useRef<{ at: HTMLElement; stop: () => void }>(undefined);
  useLayoutEffect(() => {
    const at = box.current ?? undefined;
    if (at === was.current?.at) return;
    was.current?.stop();
    was.current = at ? { at, stop: attachRows(at) } : undefined;
  });
  useLayoutEffect(
    () => () => {
      was.current?.stop();
      was.current = undefined;
    },
    [],
  );
};

/** The keys the rows take. */
const ROW_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "Escape",
]);

/** Makes a list's rows stops and hears their keys; returns how to stop. */
const attachRows = (at: HTMLElement): (() => void) => {
  const stops = (): void => {
    for (const row of at.querySelectorAll<HTMLElement>("[data-row]")) {
      if (row.tabIndex !== 0) row.tabIndex = 0;
      for (const el of row.querySelectorAll<HTMLElement>(FOCUSABLE))
        if (el.tabIndex !== -1) el.tabIndex = -1;
    }
  };
  stops();
  // A page drawn as it nears the screen, or a row's box opened, draws without the list.
  const seen = new MutationObserver(stops);
  seen.observe(at, { childList: true, subtree: true });
  {
    const key = (e: KeyboardEvent): void => {
      if (!ROW_KEYS.has(e.key)) return;
      const target = e.target as HTMLElement;
      const row = target.closest<HTMLElement>("[data-row]");
      if (!row || !at.contains(row)) return;
      const rows = [...at.querySelectorAll<HTMLElement>("[data-row]")];
      const inside = [...row.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.closest("[hidden], [aria-hidden=true]"),
      );
      const onRow = target === row;
      const step = (to: HTMLElement | undefined): void => {
        if (!to) return;
        e.preventDefault();
        to.focus();
        to.scrollIntoView?.({ block: "nearest" });
      };
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!onRow && typing(target)) return;
        step(rows[rows.indexOf(row) + (e.key === "ArrowDown" ? 1 : -1)]);
      } else if (e.key === "Home" && onRow) step(rows[0]);
      else if (e.key === "End" && onRow) step(rows.at(-1));
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        if (!onRow && typing(target)) return;
        const i = onRow ? -1 : inside.indexOf(target);
        const to = e.key === "ArrowRight" ? inside[i + 1] : i <= 0 ? row : inside[i - 1];
        step(to);
      } else if (e.key === "Escape" && !onRow && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        row.focus();
      }
    };
    // Heard where the page's own handlers have had their turn: a box's Escape puts its words back
    // before this one steps out of it.
    const heard = at.getRootNode() as Document | ShadowRoot;
    heard.addEventListener("keydown", key as EventListener);
    return () => {
      seen.disconnect();
      heard.removeEventListener("keydown", key as EventListener);
    };
  }
};
