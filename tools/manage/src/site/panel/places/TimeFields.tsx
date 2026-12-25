// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One picture's time, editable: its date, its time of day and its zone, each a field, with
 * −1 h, −1 m, +1 m and +1 h to nudge it. A change is held for Publish like every other edit, once
 * the field is left or a nudge is pressed; a zone that isn't an offset says how to write one.
 *
 * @module
 */

import { useId, useState } from "react";
import { normalZone, shiftLocal } from "../../../meta/times.ts";
import { Icon } from "../kit/icons.tsx";
import type { Held } from "../pictures/model.ts";
import { reachable, type Spot, timeSetEdits } from "./model.ts";
import { TIME_FIELD_WORDS as W } from "./words.ts";

/** The nudges, in order: a label and how far each moves the time. */
export const NUDGES: readonly (readonly [label: string, ms: number])[] = [
  ["−1 h", -3_600_000],
  ["−1 m", -60_000],
  ["+1 m", 60_000],
  ["+1 h", 3_600_000],
];

/** What the fields are given. */
export interface TimeFieldsProps {
  /** The picture: its time as it will be once the edits waiting are written. */
  readonly spot: Spot;
  /** Holds the edits for Publish, with a few words saying what they do. */
  readonly onHold: (edits: readonly Held[], words: string) => void;
  /** Called once an edit is held. */
  readonly onDone?: () => void;
}

/** A clock reading's date and time of day, `YYYY-MM-DD` and `HH:MM:SS`. */
const partsOf = (taken?: string): { date: string; clock: string } => ({
  date: taken?.slice(0, 10) ?? "",
  clock: taken?.slice(11, 19) ?? "",
});

/** A time of day typed as `H:MM`, `HH:MM` or `HH:MM:SS`, as `HH:MM:SS`; nothing if it isn't one. */
export const clockOf = (text: string): string | undefined => {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!m) return undefined;
  const [h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (h > 23 || mi > 59 || s > 59) return undefined;
  return [h, mi, s].map((n) => String(n).padStart(2, "0")).join(":");
};

/** A date typed as `YYYY-MM-DD` that the calendar has; nothing otherwise. */
export const dateOf = (text: string): string | undefined => {
  const t = text.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return undefined;
  const d = new Date(`${t}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t ? undefined : t;
};

/** One picture's time fields. */
export const TimeFields = ({ spot, onHold, onDone }: TimeFieldsProps) => {
  const id = useId();
  const [date, setDate] = useState(partsOf(spot.taken).date);
  const [clock, setClock] = useState(partsOf(spot.taken).clock);
  const [zone, setZone] = useState(spot.zone ?? "");
  const [error, setError] = useState<string>();

  // A time held elsewhere (a nudge, a shift) shows here.
  const now = `${spot.taken ?? ""}|${spot.zone ?? ""}`;
  const [shown, setShown] = useState(now);
  if (shown !== now) {
    const p = partsOf(spot.taken);
    setShown(now);
    setDate(p.date);
    setClock(p.clock);
    setZone(spot.zone ?? "");
  }

  const can = reachable([spot]).length > 0;

  const hold = (taken: string, zoneText: string): void => {
    const z = zoneText.trim() ? normalZone(zoneText.trim().replace("\u2212", "-")) : undefined;
    if (zoneText.trim() && !z) {
      setError(W.badZone);
      return;
    }
    setError(undefined);
    const edits = timeSetEdits(spot, taken, z);
    if (!edits.length) return;
    onHold(edits, W.set(spot.name));
    onDone?.();
  };

  const commit = (): void => {
    const d = dateOf(date);
    const c = clockOf(clock);
    if (!d || !c) {
      setError(!d ? W.badDate : W.badClock);
      return;
    }
    hold(`${d} ${c}`, zone);
  };

  return (
    <fieldset className="tf" disabled={!can}>
      <legend>{W.time}</legend>
      <label htmlFor={`${id}-d`}>
        <span>{W.date}</span>
        <input
          id={`${id}-d`}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          onBlur={commit}
        />
      </label>
      <label htmlFor={`${id}-c`}>
        <span>{W.clock}</span>
        <input
          id={`${id}-c`}
          type="text"
          inputMode="numeric"
          value={clock}
          placeholder="13:05:00"
          size={8}
          onChange={(e) => setClock(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
        />
      </label>
      <label htmlFor={`${id}-z`}>
        <span>{W.zone}</span>
        <input
          id={`${id}-z`}
          type="text"
          value={zone}
          placeholder={W.zoneHint}
          size={6}
          onChange={(e) => setZone(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
        />
      </label>
      <fieldset className="tf-nudge">
        <legend className="vh">{W.nudges}</legend>
        {NUDGES.map(([label, ms]) => (
          <button
            key={label}
            type="button"
            className="tp-btn"
            aria-label={W.nudge(label)}
            disabled={!spot.taken}
            onClick={() => spot.taken && hold(shiftLocal(spot.taken, ms), zone)}
          >
            {label}
          </button>
        ))}
      </fieldset>
      {error ? (
        <p className="tp-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      ) : null}
    </fieldset>
  );
};
