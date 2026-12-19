// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The location history control on the map: a switch that draws the path from the Timeline file,
 * and beside it the dates it covers, which open a choice between following the pictures (the
 * selected ones, else the filtered ones, else the album) and dates set by hand. With no Timeline
 * file named, it offers to add one instead.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { answer, api } from "../../api.ts";
import { Switch } from "../../shared/Field.tsx";
import { Popover, usePopover } from "../../shared/Popover.tsx";
import { OPEN_SETTINGS } from "../../tools/index.tsx";
import { DATES_WORDS, type DatesOf, type Days, daysText, type PathPoint } from "./path.ts";

/** The path over a span, or only whether a Timeline file is named (no span). */
export const usePath = (span: { from: number; to: number } | undefined, on: boolean) =>
  useQuery({
    queryKey: ["places-path", on ? span?.from : undefined, on ? span?.to : undefined],
    queryFn: () =>
      answer(
        api.places.path.$get({
          // Its client types the span as the numbers it is read as; a query sends it as text.
          query: (on && span ? { from: String(span.from), to: String(span.to) } : {}) as never,
        }),
      ),
    staleTime: 30_000,
  });

/** The path's answer, as the map takes it. */
export interface PathAnswer {
  readonly timeline: boolean;
  readonly points: readonly PathPoint[];
  readonly zones: readonly {
    readonly from: number;
    readonly to: number;
    readonly minutes: number;
  }[];
  readonly skipped: number;
  /** Why each Timeline file that didn't read was left out of the path. */
  readonly unread?: readonly string[];
}

/** Asks the window to open Settings at Location history, which the top bar takes. */
export const addHistory = (): void => {
  globalThis.dispatchEvent(
    new CustomEvent(OPEN_SETTINGS, { detail: { section: "location-history" }, cancelable: true }),
  );
};

/** A count in words, such as `1,204 points`. */
const counted = (n: number, one: string, many: string): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const HistoryControl = (props: {
  readonly on: boolean;
  readonly onSwitch: (on: boolean) => void;
  /** Whose dates the path follows now. */
  readonly follows: Exclude<DatesOf, "custom">;
  /** The followed pictures' days, if any has a time. */
  readonly followed: Days | undefined;
  /** Dates set by hand, when the path keeps to them. */
  readonly custom: Days | undefined;
  readonly onCustom: (days: Days | undefined) => void;
  readonly path: PathAnswer | undefined;
  readonly loading: boolean;
  readonly failed?: string | undefined;
}) => {
  const pop = usePopover();
  const ids = useId();
  const days = props.custom ?? props.followed;
  const words = props.custom ? DATES_WORDS.custom : DATES_WORDS[props.follows];
  if (props.path && !props.path.timeline)
    return (
      <div className="map-history">
        <button
          type="button"
          className="btn btn--sm"
          aria-describedby={`${ids}-add`}
          onClick={addHistory}
        >
          Add location history
        </button>
        <span id={`${ids}-add`} className="vh">
          Opens Settings to choose your Google Maps Timeline file.
        </span>
      </div>
    );
  const points = props.path?.points.length ?? 0;
  const status = props.failed
    ? `Couldn't read the Timeline file: ${props.failed}`
    : props.loading
      ? "Reading the Timeline file…"
      : !days
        ? "These pictures have no capture times. Set the dates by hand."
        : points
          ? counted(points, "point", "points") +
            (props.path?.skipped
              ? `, ${props.path.skipped.toLocaleString("en-US")} more passed over to keep the path quick`
              : "")
          : "No location history for these dates.";
  const unread = props.path?.unread ?? [];
  const leftOut = unread.length ? ` · Left out: ${unread.join("; ")}` : "";
  /** A date box's value, kept a real span: the other end moves with it when they cross. */
  const setEnd = (end: "from" | "to", value: string): void => {
    // The boxes take dates only with custom dates on.
    const base = props.custom as Days;
    if (!value) return;
    const next = { ...base, [end]: value };
    if (next.from > next.to) next[end === "from" ? "to" : "from"] = value;
    props.onCustom(next);
  };
  return (
    <div className="map-history">
      <Switch label="Location history" checked={props.on} onChange={props.onSwitch} />
      {props.on && (
        <button
          type="button"
          className="btn btn--sm btn--ghost map-dates"
          aria-haspopup="dialog"
          title="Which dates the path covers"
          {...pop.button}
        >
          {words}
          {days ? ` · ${daysText(days)}` : ""}
        </button>
      )}
      {props.on && pop.open && (
        <Popover
          anchor={pop.anchor}
          label="Location history dates"
          align="end"
          width={300}
          onClose={pop.close}
        >
          <fieldset className="map-dates-pick">
            <legend>Dates on the map</legend>
            <label>
              <input
                type="radio"
                name={`${ids}-dates`}
                checked={!props.custom}
                onChange={() => props.onCustom(undefined)}
              />
              <span>
                Follow the pictures
                <small>
                  The selected pictures, else the filtered ones, else the whole album.
                  {props.followed
                    ? ` Now: ${DATES_WORDS[props.follows]}, ${daysText(props.followed)}.`
                    : ""}
                </small>
              </span>
            </label>
            <label>
              <input
                type="radio"
                name={`${ids}-dates`}
                checked={props.custom !== undefined}
                onChange={() => {
                  const today = new Date().toISOString().slice(0, 10);
                  props.onCustom(props.followed ?? { from: today, to: today });
                }}
              />
              <span>
                Custom dates
                <small>Keeps the path to the dates you set.</small>
              </span>
            </label>
            <div className="map-dates-range">
              <label>
                <span>From</span>
                <input
                  type="date"
                  value={days?.from ?? ""}
                  disabled={!props.custom}
                  onChange={(e) => setEnd("from", e.target.value)}
                />
              </label>
              <label>
                <span>To</span>
                <input
                  type="date"
                  value={days?.to ?? ""}
                  disabled={!props.custom}
                  onChange={(e) => setEnd("to", e.target.value)}
                />
              </label>
            </div>
          </fieldset>
          <output className="map-dates-status">
            {status}
            {leftOut}
          </output>
        </Popover>
      )}
      {props.on && props.failed && (
        <output className="map-note">Couldn&apos;t read the Timeline file.</output>
      )}
      {props.on && !props.failed && unread.length > 0 && (
        <output className="map-note">
          {unread.length === 1
            ? "One location history file can't be read; its days are missing."
            : `${unread.length} location history files can't be read; their days are missing.`}
        </output>
      )}
    </div>
  );
};
