// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useVirtualizer } from "@tanstack/react-virtual";
import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { type Stack, thumbUrl } from "./api.ts";
import { badgeOf, dayText, groupOf, label } from "./model.ts";
import type { View } from "./TopBar.tsx";

/** What the app asks of the grid. */
export interface GridHandle {
  /** Scrolls a stack into view. */
  reveal: (id: string) => void;
  /** How many stacks a row holds. */
  columns: () => number;
}

/** A tile's width with its gap, in px. */
const TILE = 184;

/** A row of the list: a day's heading, or stacks. */
type Row = { readonly day: string; readonly count: number } | { readonly stacks: readonly Stack[] };

/** A stack's badge: its most urgent status. */
const Badge = ({ stack }: { readonly stack: Stack }) => {
  const b = badgeOf(stack);
  if (!b) return null;
  return (
    <span
      className={`badge ${groupOf(b.status)}`}
      title={`${b.to}: ${b.status}${b.why ? ` (${b.why.join(", ")})` : ""}`}
    >
      {label(b.status)}
    </span>
  );
};

export const Grid = (props: {
  readonly ref: Ref<GridHandle>;
  readonly days: readonly { day: string; stacks: Stack[] }[];
  readonly view: View;
  readonly selected: ReadonlySet<string>;
  readonly focus: string | undefined;
  readonly onPick: (id: string, how: "one" | "toggle" | "range") => void;
  readonly onOpen: () => void;
}) => {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = scroller.current as HTMLDivElement;
    const watch = new ResizeObserver(([e]) => setWidth(e?.contentRect.width ?? 0));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const across = props.view === "grid" ? Math.max(1, Math.floor(width / TILE)) : 1;
  const rows = useMemo(
    () =>
      props.days.flatMap(({ day, stacks }): Row[] => [
        { day, count: stacks.length },
        ...Array.from({ length: Math.ceil(stacks.length / across) }, (_, i) => ({
          stacks: stacks.slice(i * across, (i + 1) * across),
        })),
      ]),
    [props.days, across],
  );
  const list = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => ("day" in (rows[i] as Row) ? 40 : props.view === "grid" ? TILE : 56),
    overscan: 6,
  });
  useImperativeHandle(props.ref, () => ({
    reveal: (id) => {
      const at = rows.findIndex((r) => "stacks" in r && r.stacks.some((s) => s.id === id));
      if (at !== -1) list.scrollToIndex(at, { align: "auto" });
    },
    columns: () => across,
  }));
  const pick = (id: string, e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }): void =>
    props.onPick(id, e.shiftKey ? "range" : e.metaKey || e.ctrlKey ? "toggle" : "one");

  return (
    <div ref={scroller} className={`scroller ${props.view}`}>
      <div style={{ height: list.getTotalSize(), position: "relative" }}>
        {list.getVirtualItems().map((v) => {
          const row = rows[v.index] as Row;
          return (
            <div
              key={v.key}
              className="row"
              style={{ transform: `translateY(${v.start}px)`, height: v.size }}
            >
              {"day" in row ? (
                <h3 className="day">
                  {dayText(row.day)} <small>{row.count}</small>
                </h3>
              ) : (
                row.stacks.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="tile"
                    aria-pressed={props.selected.has(s.id)}
                    data-focus={props.focus === s.id || undefined}
                    onClick={(e) => pick(s.id, e)}
                    onDoubleClick={props.onOpen}
                    title={s.files.map((f) => f.name).join("\n")}
                  >
                    <img
                      src={thumbUrl(s.id, "thumb")}
                      alt={s.facts.alt ?? ""}
                      loading="lazy"
                      decoding="async"
                    />
                    <span className="name">{s.files[0]?.name}</span>
                    {props.view === "timeline" && (
                      <span className="when">
                        {s.facts.taken?.slice(11, 16)} {s.facts.title ?? s.facts.headline ?? ""}
                      </span>
                    )}
                    {s.files.length > 1 && <span className="stacked">{s.files.length}</span>}
                    {s.alone && (
                      <span className="alone" title={label(s.alone)} aria-label={label(s.alone)}>
                        !
                      </span>
                    )}
                    <Badge stack={s} />
                  </button>
                ))
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
