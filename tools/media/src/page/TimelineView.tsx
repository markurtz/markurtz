// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { type PointerEvent, useState } from "react";
import type { Previewed, Stack } from "./api.ts";
import { clockOf, lanesOf, shiftEdits, shiftText } from "./edit.ts";
import { usePreviewing } from "./Editors.tsx";

/** A time of day for a dot's label. */
const timeOf = (stack: Stack): string => stack.facts.taken?.slice(11, 16) ?? "";

/**
 * One lane per camera across the folder's time. Dragging a lane's handle slides its pictures; on
 * letting go, it previews shifting the times of every picture that camera took in the folder,
 * filtered out or not, by as much.
 */
export const TimelineView = (props: {
  readonly stacks: readonly Stack[];
  /** Every picture in the folder, which a shift moves. */
  readonly all: readonly Stack[];
  readonly selected: ReadonlySet<string>;
  readonly onPick: (id: string, how: "one" | "toggle") => void;
  readonly onPreview: (preview: Previewed) => void;
}) => {
  const lanes = lanesOf(props.stacks);
  const run = usePreviewing(props.onPreview);
  const [drag, setDrag] = useState<{ camera: string; from: number; dx: number; width: number }>();
  const clocks = lanes.flatMap((l) => l.stacks.map((s) => clockOf(s) as number));
  const start = Math.min(...clocks);
  const span = Math.max(Math.max(...clocks) - start, 60_000);
  /** How far along the track a time is, in percent. */
  const at = (ms: number): number => ((ms - start) / span) * 100;
  /** The time a drag of so many pixels, along a lane so wide, moves by. */
  const msOf = (dx: number, width: number): number => (dx / width) * span;
  const letGo = (lane: (typeof lanes)[number], e: PointerEvent): void => {
    if (!drag) return;
    const ms = msOf(e.clientX - drag.from, drag.width);
    const shift = shiftText(ms);
    setDrag(undefined);
    const own = lanesOf(props.all).find((l) => l.camera === lane.camera)?.stacks ?? [];
    if (shift)
      run.edit(
        `Shift ${lane.camera} by ${shift}: ${own.length} ${own.length === 1 ? "picture" : "pictures"}`,
        shiftEdits(own, ms),
      );
  };
  if (!lanes.length) return <p className="empty">No picture here has a time.</p>;
  return (
    <div className="lanes">
      {lanes.map((lane) => {
        const moving = drag?.camera === lane.camera;
        return (
          <section key={lane.camera} className="lane" aria-label={lane.camera}>
            <h3>
              <button
                type="button"
                className="grip"
                title="Drag to shift this camera's times"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const line = e.currentTarget.closest(".lane")?.querySelector("ol");
                  setDrag({
                    camera: lane.camera,
                    from: e.clientX,
                    dx: 0,
                    width: (line as HTMLOListElement).getBoundingClientRect().width,
                  });
                }}
                onPointerMove={(e) => {
                  if (moving) setDrag({ ...drag, dx: e.clientX - drag.from });
                }}
                onPointerUp={(e) => letGo(lane, e)}
              >
                {lane.camera}
              </button>
              {moving && <small>{shiftText(msOf(drag.dx, drag.width)) ?? "no shift"}</small>}
            </h3>
            <ol style={moving ? { transform: `translateX(${drag.dx}px)` } : undefined}>
              {lane.stacks.map((s) => (
                <li key={s.id} style={{ insetInlineStart: `${at(clockOf(s) as number)}%` }}>
                  <button
                    type="button"
                    className="dot"
                    aria-pressed={props.selected.has(s.id)}
                    title={`${s.files[0]?.name} ${timeOf(s)}`}
                    onClick={(e) => props.onPick(s.id, e.metaKey || e.ctrlKey ? "toggle" : "one")}
                  >
                    <span className="vh">{s.files[0]?.name}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      {run.error && <p className="problem">{run.error.message}</p>}
    </div>
  );
};
