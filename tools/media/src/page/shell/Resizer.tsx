// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import { useStore, WIDTHS } from "../store/store.ts";

/** How far an arrow key moves a column's edge, in pixels. */
export const STEP = 16;

/**
 * The inner edge of a side column: dragged, or moved with the arrow keys, it sets the column's
 * width, kept between launches; a double click folds the column.
 */
export const Resizer = ({ side }: { readonly side: "left" | "right" }) => {
  const [width, store] = useStore((s) => s.widths[side]);
  const from = useRef<{ x: number; width: number }>(undefined);
  /** Which way a move to the right widens the column. */
  const sign = side === "left" ? 1 : -1;
  const down = (e: PointerEvent<HTMLDivElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, width };
  };
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    if (from.current)
      store.setWidth(side, from.current.width + sign * (e.clientX - from.current.x));
  };
  const up = (): void => {
    from.current = undefined;
  };
  const key = (e: KeyboardEvent<HTMLDivElement>): void => {
    const by = e.key === "ArrowRight" ? STEP : e.key === "ArrowLeft" ? -STEP : 0;
    if (!by) return;
    e.preventDefault();
    store.setWidth(side, width + sign * by);
  };
  return (
    // A separator that moves is a control: it takes focus and the arrow keys.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <hr
      aria-orientation="vertical"
      aria-label={side === "left" ? "Album column width" : "Details column width"}
      aria-valuenow={width}
      aria-valuemin={WIDTHS[side].min}
      aria-valuemax={WIDTHS[side].max}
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
