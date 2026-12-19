// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The gallery: the pictures shown, in rows that keep each picture's shape, under a heading for
 * each day (with the day's scene), each scene, or none. The heading of the group at the top stays
 * in sight while the rows scroll under it, and clicking any heading picks its group. Only the rows
 * on screen are drawn, so an album of thousands scrolls as easily as one of ten.
 *
 * Picking: a click picks one, Shift a range, Cmd adds or takes away; dragging a box over empty
 * space picks what it covers (with Shift or Cmd, as well as what was picked); a click on empty
 * space clears. The arrows move the keyboard's place, Shift with them picking as they go; Enter
 * or Space opens the picture on its own.
 *
 * @module
 */

import { useVirtualizer } from "@tanstack/react-virtual";
import { type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Picture } from "../../api.ts";
import { isArrow, useViewKeys } from "../../select/keys.ts";
import { touchedOf, warningOf } from "../../select/marks.ts";
import { Tile } from "../../shared/Tile.tsx";
import { statusOf, useShown } from "../../store/media.ts";
import { type Store, useStore } from "../../store/store.ts";
import {
  type Box,
  groupsOf,
  hitsOf,
  type Line,
  layoutOf,
  lineOf,
  orderOf,
  stepOf,
} from "./layout.ts";
import { ratioOf, useRatios } from "./ratios.ts";
import "./gallery.css";

/** The space around the rows, in px. */
const PAD = 16;

/** How far a press may move and still be a click, in px. */
const STILL = 4;

/** A group's heading: its day or scene, the count, and a click that picks the group. */
const Heading = (props: {
  readonly line: Extract<Line, { kind: "head" }>;
  readonly store: Store;
  readonly sticky?: boolean;
}) => {
  const g = props.line.group;
  return (
    <h2 className={props.sticky ? "gallery-head sticky" : "gallery-head"}>
      <button
        type="button"
        title={`Pick the ${g.pictures.length} ${g.pictures.length === 1 ? "picture" : "pictures"}`}
        onClick={(e) =>
          props.store.select(
            g.pictures.map((p) => p.id),
            e.shiftKey || e.metaKey || e.ctrlKey,
          )
        }
      >
        <span>{g.title}</span>
        {g.scene !== undefined && (
          <span className="gallery-scene">
            {g.scene}
            {g.more !== undefined && <small> and {g.more} more</small>}
          </span>
        )}
        <small>{g.pictures.length}</small>
      </button>
    </h2>
  );
};

/** Where a pointer is over the rows. */
const at = (e: PointerEvent<HTMLElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

/** Where a drag began, and what was picked before it, when it adds. */
interface Drag {
  readonly x: number;
  readonly y: number;
  readonly base: readonly string[];
  readonly add: boolean;
}

export const GalleryView = () => {
  const shown = useShown();
  const [selected, store] = useStore((s) => s.selected);
  const [focus] = useStore((s) => s.focus);
  const [size] = useStore((s) => s.size);
  const [grouping] = useStore((s) => s.grouping);
  const [album] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const byId = useMemo(() => new Map(shown.map((p) => [p.id, p])), [shown]);
  // Only a picture the album gives no size needs its thumbnail's shape.
  const [measured, onLoad] = useRatios((id) => !byId.get(id)?.width);
  const [box, setBox] = useState<Box>();
  const drag = useRef<Drag>(undefined);
  // Its width is read before the first paint, and again whenever it changes: rows laid out for
  // no width would be a pixel tall, and the list would ask for every thumbnail at once.
  useLayoutEffect(() => {
    const el = scroller.current as HTMLDivElement;
    setWidth(el.clientWidth);
    const watch = new ResizeObserver(([e]) => setWidth(e?.contentRect.width ?? 0));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const sized = width > 0;
  const { lines, height } = useMemo(
    () =>
      sized
        ? layoutOf(
            groupsOf(shown, grouping),
            (p) => ratioOf(p, measured),
            Math.max(1, width - PAD * 2),
            size,
          )
        : { lines: [], height: 0 },
    [sized, shown, grouping, measured, width, size],
  );
  const order = useMemo(() => orderOf(lines), [lines]);
  const touched = useMemo(() => touchedOf(changes, shown), [changes, shown]);
  // TanStack Virtual's hook answers with functions the compiler can't memoize: this view is left
  // as it is written, and nothing memoized is handed the list.
  // oxlint-disable-next-line react/incompatible-library
  const list = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (lines[i + 1]?.y ?? height) - (lines[i] as Line).y,
    overscan: 4,
  });
  // Rows can change height without changing in number (a side folded, a shape arriving): the
  // list sizes its rows again whenever the layout changes, so it draws the stretch on screen.
  useEffect(() => list.measure(), [lines, list]);
  // The keyboard's place stays in sight when it moves, whichever view or panel moved it; a layout
  // changing under a scroll doesn't pull the view back to it.
  const placed = useRef(lines);
  useLayoutEffect(() => {
    placed.current = lines;
  }, [lines]);
  // Coming back from Single, the focus is already set: it is scrolled to once there is a width.
  useEffect(() => {
    if (focus === undefined || !sized) return;
    const row = lineOf(placed.current, focus);
    if (row !== -1) list.scrollToIndex(row, { align: "auto" });
  }, [focus, list, sized]);
  useViewKeys((e) => {
    if (isArrow(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const to = stepOf(lines, focus, e.key);
      /* v8 ignore next -- the window shows its empty state, not an empty gallery */
      if (to === undefined) return false;
      if (e.shiftKey) store.pick(to, "range", order);
      else store.pick(to);
      return true;
    }
    if ((e.key === "Enter" || e.key === " ") && focus !== undefined && byId.has(focus)) {
      if (!selected.has(focus)) store.pick(focus);
      store.setView("single");
      return true;
    }
    return false;
  });
  const down = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const add = e.shiftKey || e.metaKey || e.ctrlKey;
    drag.current = { ...at(e), base: add ? [...selected] : [], add };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    const from = drag.current;
    if (!from) return;
    const to = at(e);
    if (Math.abs(to.x - from.x) < STILL && Math.abs(to.y - from.y) < STILL) return;
    const next = {
      left: Math.min(from.x, to.x),
      top: Math.min(from.y, to.y),
      right: Math.max(from.x, to.x),
      bottom: Math.max(from.y, to.y),
    };
    setBox(next);
    store.select([...from.base, ...hitsOf(lines, next)]);
  };
  const up = (): void => {
    const from = drag.current;
    drag.current = undefined;
    // A click on empty space, not a drag, clears what was picked.
    if (from && !box && !from.add) store.clear();
    setBox(undefined);
  };
  const items = list.getVirtualItems();
  // The heading of the group at the top, kept in sight while its rows scroll under it.
  const top = list.scrollOffset ?? 0;
  const current = lines.findLast(
    (l): l is Extract<Line, { kind: "head" }> => l.kind === "head" && l.y < top,
  );
  return (
    <div ref={scroller} className="gallery" onLoadCapture={onLoad}>
      {current && <Heading line={current} store={store} sticky />}
      <div
        className="gallery-rows"
        style={{ height: height + PAD }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        {items.map((v) => {
          const line = lines[v.index] as Line;
          return (
            <div
              key={v.key}
              className="gallery-line"
              style={{ transform: `translateY(${line.y}px)`, height: line.height }}
            >
              {line.kind === "head" ? (
                <Heading line={line} store={store} />
              ) : (
                line.cells.map((c) => {
                  const p = byId.get(c.id) as Picture;
                  const marks = touched.get(c.id);
                  return (
                    <div
                      key={c.id}
                      className="gallery-cell"
                      style={{ left: c.x, width: c.width, height: line.height }}
                    >
                      <Tile
                        picture={p}
                        selected={selected.has(c.id)}
                        focused={focus === c.id}
                        suggestion={marks?.suggestion === true}
                        changed={marks?.changed === true}
                        warning={warningOf(p, album)}
                        status={statusOf(p, album)}
                        why={p.stack?.standings.find((s) => s.to === album)?.why}
                        onPick={(how) => store.pick(c.id, how, order)}
                        onOpen={() => {
                          store.pick(c.id);
                          store.setView("single");
                        }}
                      />
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
        {box && (
          <div
            className="gallery-box"
            aria-hidden="true"
            style={{
              left: box.left,
              top: box.top,
              width: box.right - box.left,
              height: box.bottom - box.top,
            }}
          />
        )}
      </div>
    </div>
  );
};
