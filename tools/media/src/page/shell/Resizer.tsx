// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { type KeyboardEvent, type PointerEvent, useRef, useSyncExternalStore } from "react";
import { fitWidths, roomFor, useStore, WIDTHS } from "../store/store.ts";

/** How far an arrow key moves a column's edge, in pixels. */
export const STEP = 16;

/** Hears the window change size. */
const onResize = (heard: () => void): (() => void) => {
  globalThis.addEventListener("resize", heard);
  return () => globalThis.removeEventListener("resize", heard);
};

/** The window's width. */
const viewWidth = (): number => globalThis.innerWidth;

/**
 * Each side column's width as shown in the window now, and the most its edge can be dragged to,
 * kept up to date as the window changes size.
 */
export const useColumns = (left: boolean, right: boolean) => {
  const [widths] = useStore((s) => s.widths);
  const view = useSyncExternalStore(onResize, viewWidth);
  const open = { left, right };
  const shown = fitWidths(widths, view, open);
  return {
    left: { width: shown.left, max: roomFor("left", shown, view, open) },
    right: { width: shown.right, max: roomFor("right", shown, view, open) },
  };
};

/**
 * The inner edge of a side column: dragged, or moved with the arrow keys, it sets the column's
 * width, kept between launches, up to `max`, which leaves the middle its room; a double click
 * folds the column.
 */
export const Resizer = ({
  side,
  width,
  max,
}: {
  readonly side: "left" | "right";
  /** The column's width as shown. */
  readonly width: number;
  readonly max: number;
}) => {
  const [, store] = useStore((s) => s.widths[side]);
  const to = (w: number): void => store.setWidth(side, Math.min(max, w));
  const from = useRef<{ x: number; width: number }>(undefined);
  /** Which way a move to the right widens the column. */
  const sign = side === "left" ? 1 : -1;
  const down = (e: PointerEvent<HTMLDivElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, width };
  };
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    if (from.current) to(from.current.width + sign * (e.clientX - from.current.x));
  };
  const up = (): void => {
    from.current = undefined;
  };
  const key = (e: KeyboardEvent<HTMLDivElement>): void => {
    const by = e.key === "ArrowRight" ? STEP : e.key === "ArrowLeft" ? -STEP : 0;
    if (!by) return;
    e.preventDefault();
    to(width + sign * by);
  };
  return (
    // A separator that moves is a control: it takes focus and the arrow keys.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <hr
      aria-orientation="vertical"
      aria-label={side === "left" ? "Album column width" : "Details column width"}
      aria-valuenow={width}
      aria-valuemin={WIDTHS[side].min}
      aria-valuemax={max}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the edge moves by keys too
      tabIndex={0}
      className="resizer"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      onDoubleClick={() => store.fold(`shell.${side}`)}
    />
  );
};
