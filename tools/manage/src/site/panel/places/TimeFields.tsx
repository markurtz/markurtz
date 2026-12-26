// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One picture's time, typed: its date, its time of day and its zone, each a field, with −1 h,
 * −1 m, +1 m and +1 h to nudge it. A picture with no time is given one here. The typed time is
 * held for Publish like every other edit when the form is sent, and the form closes; a nudge is
 * held at once and the form stays open for the next. A date, time or zone that isn't one says how
 * to write it, and an emptied zone takes the zone off.
 *
 * @module
 */

import { type FormEvent, type KeyboardEvent, useId, useState } from "react";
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
  /** Closes the fields: once the typed time is held, or when they are left as they were. */
  readonly onDone: () => void;
  /** Opens Shift time for this picture in place of the fields, where there is one to open. */
  readonly onShift?: () => void;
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

/** Whether a key is Enter meant for the form, not one that picks a word while composing text. */
const isEnter = (e: KeyboardEvent): boolean =>
  e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229;

/** The zone as typed: an offset, "" for none, or nothing where it isn't one. */
const zoneOf = (text: string): string | undefined => (text.trim() ? normalZone(text.trim()) : "");

/** One picture's time fields. */
export const TimeFields = ({ spot, onHold, onDone, onShift }: TimeFieldsProps) => {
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

  /** Holds a time and zone, and says whether the zone could be read. */
  const hold = (taken: string, zoneText: string): boolean => {
    const z = zoneOf(zoneText);
    if (z === undefined) {
      setError(W.badZone);
      return false;
    }
    setError(undefined);
    const edits = timeSetEdits(spot, taken, z);
    if (edits.length) onHold(edits, W.set(spot.name));
    return true;
  };

  const submit = (e?: FormEvent): void => {
    e?.preventDefault();
    const d = dateOf(date);
    const c = clockOf(clock);
    if (!d || !c) {
      setError(d ? W.badClock : W.badDate);
      return;
    }
    if (hold(`${d} ${c}`, zone)) onDone();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (!isEnter(e)) return;
    e.preventDefault();
    submit();
  };

  return (
    <form className="tp-act" aria-label={W.time} onSubmit={submit}>
      <fieldset className="tf" disabled={!can}>
        <legend>{W.time}</legend>
        <label htmlFor={`${id}-d`}>
          <span>{W.date}</span>
          <input
            id={`${id}-d`}
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setError(undefined);
            }}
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
            autoComplete="off"
            onChange={(e) => {
              setClock(e.target.value);
              setError(undefined);
            }}
            onKeyDown={onKey}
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
            autoComplete="off"
            onChange={(e) => {
              setZone(e.target.value);
              setError(undefined);
            }}
            onKeyDown={onKey}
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
              onClick={() => spot.taken && hold(shiftLocal(spot.taken, ms), spot.zone ?? "")}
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
      <p className="tp-act-foot">
        {onShift && spot.taken ? (
          <button type="button" className="tp-btn tf-shift" onClick={onShift}>
            {W.shift}
          </button>
        ) : null}
        <button type="button" className="tp-btn" onClick={onDone}>
          {W.cancel}
        </button>
        <button type="submit" className="tp-btn primary" disabled={!can}>
          {W.apply}
        </button>
      </p>
    </form>
  );
};
