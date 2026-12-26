// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Shift time and Set place: the two actions the picture views share, from the bulk bar, a group's
 * header or a camera's column. Each is a small form over some pictures that holds its edits for
 * Publish with every other edit, then says so and closes.
 *
 * - Shift time moves the clock reading by a shift such as `+1h` or `-30m`, or gives a zone,
 *   keeping the moment or the clock reading, typed or from each picture's place. It shows what
 *   the first pictures' times become before anything is held.
 * - Set place is the place picker (picker.tsx), under the name these views know it by.
 *
 * A picture the site alone has takes every edit, but keeps a town, not the exact spot.
 *
 * @module
 */

import { type FormEvent, useId, useMemo, useState } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { parseShift, zoneFor } from "../../../meta/times.ts";
import { Icon } from "../kit/icons.tsx";
import { Seg, Tip } from "../kit/parts.tsx";
import { type Held, media } from "../pictures/model.ts";
import { TIME_WORDS as W } from "../words.ts";
import { PlacePicker, type PlacePickerProps } from "./picker.tsx";
import { movedText } from "./time-text.ts";
import { movedOf, reachable, type Spot, spotOf, type TimeOp, timeEdits } from "./model.ts";

export { shortTime } from "./time-text.ts";

/** The pictures' spots: where and when each is, for the actions. */
export const spotsOf = (pictures: readonly Picture[]): Spot[] => pictures.map(spotOf);

/** What both actions are given. */
export interface ActionProps {
  readonly spots: readonly Spot[];
  /** Holds the edits for Publish, with a few words saying what they do. */
  readonly onHold: (edits: readonly Held[], words: string) => void;
  /** Closes the form: after holding, or on Cancel. */
  readonly onDone: () => void;
}

/** A clock reading to check a zone's name against. */
const ANY_TIME = "2000-01-01 12:00:00";

/** How many pictures the preview lists before "+N more". */
export const PREVIEW_ROWS = 3;

/** Runs a step of a form: busy while it runs, and what went wrong said if it fails. */
const useRun =
  (setBusy: (busy: boolean) => void, setError: (error: string | undefined) => void) =>
  async (step: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await step();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

/** The form's head: an icon, its name, and how many pictures it acts on. */
const Head = ({ icon, name, n }: { icon: "clock" | "pin"; name: string; n: number }) => (
  <p className="tp-act-head">
    <Icon name={icon} />
    <b>{name}</b>
    <span>{W.pictures(n)}</span>
  </p>
);

/** Shift time: a shift or a zone for some pictures, previewed before it is held. */
export const ShiftTime = ({ spots, onHold, onDone }: ActionProps) => {
  const id = useId();
  const [mode, setMode] = useState<"shift" | "zone">("shift");
  const [shift, setShift] = useState("");
  const [zone, setZone] = useState("");
  const [keep, setKeep] = useState<"moment" | "clock">("moment");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = useRun(setBusy, setError);
  const timed = useMemo(() => reachable(spots).filter((s) => s.taken), [spots]);

  // The op as typed, or none while it isn't one yet.
  const op: TimeOp | undefined = useMemo(() => {
    if (mode === "shift") {
      const ms = parseShift(shift);
      return ms ? { kind: "shift", ms } : undefined;
    }
    const z = zone.trim();
    return z && zoneFor(z, ANY_TIME) !== undefined ? { kind: "zone", zone: z, keep } : undefined;
  }, [mode, shift, zone, keep]);
  const preview = op
    ? timed.flatMap((s) => {
        const moved = movedOf(s, op);
        return moved ? [{ s, moved }] : [];
      })
    : [];

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!op) {
      setError(mode === "shift" ? W.badShift : W.badZone);
      return;
    }
    const edits = timeEdits(timed, op);
    if (!edits.length) {
      setError(W.nothing);
      return;
    }
    onHold(edits, W.shifted(edits.length));
    onDone();
  };

  // The zone each picture's place keeps, from the places routes.
  const fromPlace = (): void => {
    const placed = timed.filter(
      (s): s is Spot & { lat: number; lon: number; taken: string } =>
        s.lat !== undefined && s.lon !== undefined,
    );
    if (!placed.length) {
      setError(W.nothing);
      return;
    }
    void run(async () => {
      const got = await media<{ names: (string | null)[] }>("/places/zones", {
        points: placed.map((s) => ({
          lat: s.lat,
          lon: s.lon,
          taken: s.taken,
          ...(s.zone ? { zone: s.zone } : {}),
        })),
      });
      const edits = placed.flatMap((s, i) => {
        const name = got.names[i];
        return name ? timeEdits([s], { kind: "zone", zone: name, keep }) : [];
      });
      if (!edits.length) {
        setError(W.nothing);
        return;
      }
      onHold(edits, W.shifted(edits.length));
      onDone();
    });
  };

  return (
    <form className="tp-act" onSubmit={submit} aria-label={W.shift} aria-busy={busy}>
      <Head icon="clock" name={W.shift} n={timed.length} />
      {timed.length ? (
        <>
          <Seg
            label={W.shift}
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(undefined);
            }}
            options={[
              { value: "shift", label: W.byShift },
              { value: "zone", label: W.byZone },
            ]}
          />
          {mode === "shift" ? (
            <label className="tp-field" htmlFor={id}>
              <span className="vh">{W.shiftBy}</span>
              <input
                id={id}
                value={shift}
                placeholder={W.shiftHint}
                autoComplete="off"
                spellCheck={false}
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens to be typed in
                autoFocus
                onChange={(e) => {
                  setShift(e.target.value);
                  setError(undefined);
                }}
              />
            </label>
          ) : (
            <>
              <label className="tp-field" htmlFor={id}>
                <span className="vh">{W.zoneTo}</span>
                <input
                  id={id}
                  value={zone}
                  placeholder={W.zoneHint}
                  autoComplete="off"
                  spellCheck={false}
                  // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens to be typed in
                  autoFocus
                  onChange={(e) => {
                    setZone(e.target.value);
                    setError(undefined);
                  }}
                />
                <button
                  type="button"
                  className="k-icon-button"
                  title={W.zoneFromPlace}
                  aria-label={W.zoneFromPlace}
                  disabled={busy}
                  onClick={fromPlace}
                >
                  <Icon name="pin" />
                </button>
              </label>
              <span className="tp-keep">
                <Seg
                  label={W.zoneTo}
                  value={keep}
                  onChange={setKeep}
                  options={[
                    { value: "moment", label: W.keepMoment },
                    { value: "clock", label: W.keepClock },
                  ]}
                />
                <Tip text={keep === "moment" ? W.keepMomentTip : W.keepClockTip} />
              </span>
            </>
          )}
          {preview.length ? (
            <ul className="tp-preview" aria-label={W.shift}>
              {preview.slice(0, PREVIEW_ROWS).map(({ s, moved }) => {
                const [from, to] = movedText(
                  { taken: s.taken as string, zone: s.zone },
                  { taken: moved.taken, zone: moved.zone ?? s.zone },
                );
                return (
                  <li key={s.picture.id}>
                    <b title={s.name}>{s.name}</b>
                    <span>{from}</span>
                    <Icon name="right" />
                    <span className="to">{to}</span>
                  </li>
                );
              })}
              {preview.length > PREVIEW_ROWS ? (
                <li className="more">{W.more(preview.length - PREVIEW_ROWS)}</li>
              ) : null}
            </ul>
          ) : op ? (
            <p className="tp-quiet">{W.nothing}</p>
          ) : null}
        </>
      ) : (
        <p className="tp-quiet">{W.noTimes}</p>
      )}
      {error ? (
        <p className="tp-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="tp-act-foot">
        <button type="button" className="tp-btn" onClick={onDone}>
          {W.cancel}
        </button>
        <button type="submit" className="tp-btn primary" disabled={!preview.length || busy}>
          {(mode === "shift" ? W.apply : W.applyZone)(preview.length)}
        </button>
      </p>
    </form>
  );
};

/** What Set place is given: the place picker's props. */
export type SetPlaceProps = PlacePickerProps;

/** Set place: the place picker, under the name the picture screens know it by. */
export const SetPlace = PlacePicker;
export { PlacePicker, type PlacePickerProps };
