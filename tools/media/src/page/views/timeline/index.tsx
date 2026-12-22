// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The timeline: the pictures shown as moments down the page, like the site's album timeline, with
 * a line on top that jumps to each moment, and a column per camera (the phone last) plus a last
 * column of where the phone was, from the Timeline file. A camera whose clock is off sits high or
 * low against the others: dragging its column's heading up or down shifts every picture that
 * camera took in the album by as much, into Changes. A dot picks (Shift a range, Cmd to add); a
 * moment's heading picks the moment; Time opens the Time tool for the pictures picked.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { type PointerEvent, useMemo, useState } from "react";
import { answer, api } from "../../api.ts";
import { editsOf, layOver } from "../../places/model.ts";
import { pickOf, pictureThumb } from "../../shared/Tile.tsx";
import { useShell } from "../../shell/context.ts";
import { nameOf, useMedia, useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";
import { TimeDrawer } from "../../time/index.tsx";
import { cameraOf, moveTimes, shiftText, timeChanges } from "../../time/model.ts";
import {
  camerasOf,
  type Moment,
  momentLabel,
  momentsOf,
  momentSub,
  PX_PER_MIN,
  placeIn,
  staysIn,
} from "./model.ts";
import "./timeline.css";

/** The fewest moments that get a jump line. */
export const MIN_JUMPS = 3;

/** A drag of a camera's heading: which camera, where it started, how far it has gone. */
interface Drag {
  readonly camera: string;
  readonly from: number;
  readonly dy: number;
}

/** A drag's shift: a minute for every few pixels, to the whole minute. */
export const dragMs = (dy: number): number => Math.round(dy / PX_PER_MIN) * 60_000;

/** The location history over a span, or nothing when no Timeline file is named. */
const useHistory = (from: number | undefined, to: number | undefined) =>
  useQuery({
    queryKey: ["places-history", from, to],
    queryFn: () =>
      answer(api.places.history.$get({ query: { from: String(from), to: String(to) } })),
    enabled: from !== undefined && to !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  });

export const TimelineView = () => {
  const shown = useShown();
  const media = useMedia();
  const [changes] = useStore((s) => s.changes);
  const [selected, store] = useStore((s) => s.selected);
  const { tell } = useShell();
  const [drag, setDrag] = useState<Drag>();
  const [timing, setTiming] = useState(false);
  const laid = useMemo(() => layOver(shown, changes), [shown, changes]);
  const moments = useMemo(() => momentsOf(laid), [laid]);
  const cameras = useMemo(() => camerasOf(laid), [laid]);
  const order = useMemo(
    () => moments.flatMap((m) => m.pictures.map((p) => p.picture.id)),
    [moments],
  );
  const history = useHistory(moments[0]?.from, moments.at(-1)?.to);
  const stays = history.data?.stays ?? [];
  const withHistory = history.data?.timeline === true;
  const staysLeft = history.data?.left ?? 0;
  const columns = [...cameras, ...(withHistory ? ["Location history"] : [])];
  const untimed = laid.length - moments.reduce((n, m) => n + m.pictures.length, 0);

  /** Lets go of a camera's heading: shifts every picture by that camera in the album. */
  const letGo = (): void => {
    if (!drag) return;
    setDrag(undefined);
    const ms = dragMs(drag.dy);
    if (!ms) return;
    const all = layOver(
      (media.data?.pictures ?? []).filter((p) => cameraOf(p) === drag.camera),
      editsOf(changes),
    );
    const op = { kind: "shift" as const, ms };
    const moved = moveTimes(all, op);
    for (const c of timeChanges(moved, op))
      if (Object.keys(c.set).length) store.collectChange(c);
      else store.dropChange(c.id);
    tell({
      text: `${drag.camera} ${shiftText(ms)}: ${moved.length} ${moved.length === 1 ? "time" : "times"} in Unsaved edits.`,
    });
  };

  const column = (m: Moment, camera: string) => {
    const moving = drag?.camera === camera;
    const own = m.pictures.filter((p) => cameraOf(p.picture) === camera);
    return (
      <ol
        key={camera}
        className="tl-col"
        aria-label={camera}
        style={{ height: m.height, ...(moving ? { transform: `translateY(${drag.dy}px)` } : {}) }}
      >
        {own.map((p) => {
          const src = pictureThumb(p.picture);
          const pending = p.pending["taken"] ?? p.pending["zone"];
          return (
            <li key={p.picture.id} style={{ top: `${placeIn(m, p.at) * 100}%` }}>
              <button
                type="button"
                className={`tl-dot${pending ? ` ${pending.source}` : ""}`}
                aria-pressed={selected.has(p.picture.id)}
                title={`${nameOf(p.picture)} ${p.taken?.slice(11, 19) ?? ""}${pending?.reason ? ` (${pending.reason})` : ""}`}
                onClick={(e) => store.pick(p.picture.id, pickOf(e), order)}
                onDoubleClick={() => {
                  store.pick(p.picture.id);
                  store.setView("single");
                }}
              >
                {src ? <img src={src} alt="" loading="lazy" /> : null}
                <span className="vh">{nameOf(p.picture)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    );
  };

  const historyColumn = (m: Moment) => (
    <ol
      key="history"
      className="tl-col tl-history"
      aria-label="Location history"
      style={{ height: m.height }}
    >
      {staysIn(m, stays).map(({ stay, top, bottom }) => (
        <li
          key={stay.from}
          className={stay.moving ? "moving" : "stay"}
          style={{ top: `${top * 100}%`, height: `${Math.max(bottom - top, 0) * 100}%` }}
          title={stay.moving ? "Moving" : [stay.town, stay.country].filter(Boolean).join(", ")}
        >
          {!stay.moving && <span>{stay.town ?? "Somewhere"}</span>}
        </li>
      ))}
    </ol>
  );

  if (!moments.length)
    return (
      <p className="empty">
        No capture times here. Try Suggest places and times, under Maintenance.
      </p>
    );
  return (
    <div className="timeline-view" style={{ "--tl-cols": columns.length } as React.CSSProperties}>
      <div className="tl-top">
        {moments.length >= MIN_JUMPS && (
          <nav className="tl-jumps" aria-label="Jump to a moment">
            {moments.map((m) => (
              <a key={m.id} href={`#${m.id}`} title={momentLabel(m).day}>
                <span className="vh">{momentLabel(m).day}</span>
              </a>
            ))}
          </nav>
        )}
        <button
          type="button"
          className="btn btn--sm"
          disabled={!selected.size}
          onClick={() => setTiming(true)}
        >
          Time…
        </button>
        {untimed > 0 && <small className="muted">{untimed} with no time</small>}
        {staysLeft > 0 && (
          <small className="muted">
            Location history: the last {staysLeft} {staysLeft === 1 ? "stay" : "stays"} left out
            (too many to draw)
          </small>
        )}
      </div>
      <div className="tl-heads">
        <span className="tl-rail" />
        {columns.map((camera) => {
          const moving = drag?.camera === camera;
          const located = camera === "Location history" && withHistory;
          return (
            <span key={camera} className="tl-head">
              {located ? (
                camera
              ) : (
                <button
                  type="button"
                  className="tl-grip"
                  title="Drag up or down to shift this camera's times"
                  onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    setDrag({ camera, from: e.clientY, dy: 0 });
                  }}
                  onPointerMove={(e) => {
                    if (moving) setDrag({ ...drag, dy: e.clientY - drag.from });
                  }}
                  onPointerUp={letGo}
                  onPointerCancel={() => setDrag(undefined)}
                >
                  <span className="tl-camera">{camera}</span>
                  {moving && (
                    <small>{dragMs(drag.dy) ? shiftText(dragMs(drag.dy)) : "no shift"}</small>
                  )}
                </button>
              )}
            </span>
          );
        })}
      </div>
      {moments.map((m) => {
        const { day, span } = momentLabel(m);
        const sub = momentSub(m);
        return (
          <section key={m.id} id={m.id} className="tl-moment" aria-label={`${day} ${span}`}>
            <h3 className="tl-rail">
              <button
                type="button"
                onClick={() => store.select(m.pictures.map((p) => p.picture.id))}
              >
                {day}
              </button>
              <small>{span}</small>
              {sub && <small>{sub}</small>}
            </h3>
            {cameras.map((camera) => column(m, camera))}
            {withHistory && historyColumn(m)}
          </section>
        );
      })}
      {timing && <TimeDrawer onClose={() => setTiming(false)} />}
    </div>
  );
};
