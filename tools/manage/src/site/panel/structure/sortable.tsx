// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Rows that move, by pointer or by keyboard, as the WAI-ARIA drag-and-drop practice has it: each
 * row has a grip; a pointer drags it, and with the keyboard Space or Enter picks it up, the arrow
 * keys carry it between the places it may go, Space or Enter puts it down and Escape puts it back.
 * Alt with an arrow key, on the row itself, moves it one place at once. A line shows where it will
 * land, and each step is said aloud through a live region.
 *
 * @module
 */

import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { STRUCTURE } from "./words.ts";

/** What the rows that move are. */
export interface SortSpec {
  /** How many rows. */
  readonly count: number;
  /**
   * Where row `i` may go: each place by the index of the row it goes before (`count` for the end),
   * as the rows are now. Places that leave it where it is are left out; none means it stays.
   */
  readonly placesOf: (i: number) => readonly number[];
  /** A row's name, as it is said aloud. */
  readonly nameOf: (i: number) => string;
  /** Moves row `i` to a place. */
  readonly onMove: (i: number, to: number) => void;
}

/** A place, in words: before a row, or at the end. */
const placeWords = (spec: SortSpec, to: number): string =>
  to >= spec.count ? STRUCTURE.atEnd : STRUCTURE.before(spec.nameOf(to));

/** Row `i`'s places and its own, in order: where the arrow keys carry it. */
const stopsOf = (spec: SortSpec, i: number): number[] =>
  [...new Set([...spec.placesOf(i), i])].toSorted((a, b) => a - b);

/** The place a pointer at `y` is over: before the first row whose middle is below it. */
export const placeAt = (boxes: readonly { top: number; height: number }[], y: number): number => {
  const found = boxes.findIndex((b) => y < b.top + b.height / 2);
  return found < 0 ? boxes.length : found;
};

/** The allowed place nearest to one, or the row's own when none is allowed. */
export const nearest = (allowed: readonly number[], own: number, at: number): number =>
  allowed.reduce(
    (best, p) => (Math.abs(p - at) < Math.abs(best - at) ? p : best),
    allowed.length > 0 ? (allowed[0] as number) : own,
  );

/** The rows' moves: props for each grip and row, where a lifted row would land, and what to say. */
export const useSortable = (spec: SortSpec) => {
  const [lifted, setLifted] = useState<number>();
  const [target, setTarget] = useState<number>();
  const [said, setSaid] = useState("");
  const rows = useRef(new Map<number, HTMLElement>());
  const dragging = useRef(false);
  const latest = useRef(spec);
  useEffect(() => {
    latest.current = spec;
  }, [spec]);

  const drop = useCallback((): void => {
    setLifted(undefined);
    setTarget(undefined);
    dragging.current = false;
  }, []);

  /** Moves row `i` to `to`, if that moves it, and says where it went. */
  const moveTo = useCallback((i: number, to: number): void => {
    const s = latest.current;
    if (to !== i && s.placesOf(i).includes(to)) {
      setSaid(STRUCTURE.placed(s.nameOf(i), placeWords(s, to)));
      s.onMove(i, to);
    } else setSaid(STRUCTURE.putBack(s.nameOf(i)));
  }, []);

  const step = (i: number, from: number, by: -1 | 1): number => {
    const stops = stopsOf(latest.current, i);
    const at = stops.indexOf(from);
    return stops[Math.min(stops.length - 1, Math.max(0, at + by))] as number;
  };

  /** A grip's props: the button that picks row `i` up. */
  const gripProps = (i: number) => ({
    "aria-pressed": lifted === i,
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>): void => {
      const s = latest.current;
      if (lifted !== i) {
        if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          // Alt with an arrow key moves it one place at once, as on its row.
          e.preventDefault();
          const next = step(i, i, e.key === "ArrowDown" ? 1 : -1);
          if (next !== i) moveTo(i, next);
          return;
        }
        if (e.key !== " " && e.key !== "Enter") return;
        if (s.placesOf(i).length === 0) return;
        e.preventDefault();
        setLifted(i);
        setTarget(i);
        setSaid(STRUCTURE.lifted(s.nameOf(i)));
        return;
      }
      const at = target ?? i;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const next = step(i, at, e.key === "ArrowDown" ? 1 : -1);
        setTarget(next);
        setSaid(next === i ? STRUCTURE.putBack(s.nameOf(i)) : placeWords(s, next));
      } else if (e.key === " " || e.key === "Enter") {
        drop();
        moveTo(i, at);
      } else if (e.key === "Escape") {
        drop();
        setSaid(STRUCTURE.putBack(s.nameOf(i)));
      } else if (e.key === "Tab") {
        drop();
        return;
      } else return;
      e.preventDefault();
      // Escape here puts the row back only: the panel's own Escape (a step back) never hears it.
      e.stopPropagation();
    },
    onBlur: (): void => {
      if (lifted === i && !dragging.current) drop();
    },
    onPointerDown: (e: PointerEvent<HTMLButtonElement>): void => {
      if (e.button !== 0 || latest.current.placesOf(i).length === 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragging.current = true;
      setLifted(i);
      setTarget(i);
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>): void => {
      if (!dragging.current || lifted !== i) return;
      const boxes = Array.from({ length: latest.current.count }, (_, n) => {
        const r = rows.current.get(n)?.getBoundingClientRect();
        return { top: r?.top ?? 0, height: r?.height ?? 0 };
      });
      setTarget(nearest(stopsOf(latest.current, i), i, placeAt(boxes, e.clientY)));
    },
    onPointerUp: (): void => {
      if (!dragging.current || lifted !== i) return;
      const at = target ?? i;
      drop();
      moveTo(i, at);
    },
    onPointerCancel: drop,
  });

  /** A row's element, for the pointer to find places by. */
  const rowRef =
    (i: number) =>
    (el: HTMLElement | null): void => {
      if (el) rows.current.set(i, el);
      else rows.current.delete(i);
    };

  /** Alt with an arrow key, on a row: moves it one place at once. */
  const rowKeys = (i: number) => (e: KeyboardEvent<HTMLElement>) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const next = step(i, i, e.key === "ArrowDown" ? 1 : -1);
    if (next !== i) moveTo(i, next);
  };

  /** Where the lifted row would land, as a place, when it would move. */
  const line =
    lifted !== undefined && target !== undefined && target !== lifted ? target : undefined;
  return { gripProps, rowRef, rowKeys, lifted, line, said };
};

/** Says each step of a move to a screen reader, and nothing on screen. */
export const Said = ({ words }: { readonly words: string }) => (
  <output className="said" aria-live="polite">
    {words}
  </output>
);
