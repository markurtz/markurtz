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
 * - Set place finds a town by name, or the town nearest a point typed as `lat, lon`, and puts the
 *   pictures there; it also accepts the best guesses among them at once.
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
import type { Guesses } from "./guesses.ts";
import {
  movedOf,
  placeEdits,
  parsePoint,
  reachable,
  type Spot,
  spotOf,
  type TimeOp,
  timeEdits,
  type Town,
  townText,
} from "./model.ts";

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

/** A clock reading as a row says it: `Dec 24 09:39`, or the reading itself if it isn't one. */
export const shortTime = (taken: string, zone?: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(taken);
  if (!m) return taken;
  const month = new Date(Date.UTC(2000, Number(m[2]) - 1, 1)).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  return `${month} ${Number(m[3])} ${m[4]}:${m[5]}${zone ? ` ${zone.replace("-", "−")}` : ""}`;
};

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
              {preview.slice(0, PREVIEW_ROWS).map(({ s, moved }) => (
                <li key={s.picture.id}>
                  <b>{s.name}</b>
                  <span>{shortTime(s.taken as string, s.zone)}</span>
                  <Icon name="right" />
                  <span className="to">{shortTime(moved.taken, moved.zone ?? s.zone)}</span>
                </li>
              ))}
              {preview.length > PREVIEW_ROWS ? (
                <li className="more">{W.more(preview.length - PREVIEW_ROWS)}</li>
              ) : null}
            </ul>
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
          {W.apply(preview.length)}
        </button>
      </p>
    </form>
  );
};

/** What Set place is given besides the pictures: their guesses, to accept them at once. */
export interface SetPlaceProps extends ActionProps {
  readonly guesses?: ReadonlyMap<string, Guesses>;
}

/** Set place: a town found by name or nearest a point, for some pictures. */
export const SetPlace = ({ spots, onHold, onDone, guesses }: SetPlaceProps) => {
  const id = useId();
  const [where, setWhere] = useState("");
  const [town, setTown] = useState<Town>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = useRun(setBusy, setError);
  const reach = reachable(spots);
  const siteOnly = reach.some((s) => !s.files.length);
  const accepts = reach.flatMap((s) => guesses?.get(s.picture.id)?.place?.accept ?? []);

  const find = (e: FormEvent): void => {
    e.preventDefault();
    const q = where.trim();
    if (!q || busy) return;
    const point = parsePoint(q);
    void run(async () => {
      const got = await media<{ town: Town | null }>(
        point
          ? `/places/near?lat=${point.lat}&lon=${point.lon}`
          : `/places/town?${new URLSearchParams({ q })}`,
        undefined,
      );
      // A point keeps the point typed, with the names of the town nearest it.
      if (point) setTown({ ...got.town, ...point });
      else if (got.town) setTown(got.town);
      else {
        setTown(undefined);
        setError(W.notFound(q));
      }
    });
  };
  const put = (): void => {
    if (!town) return;
    onHold(placeEdits(reach, town), W.placed(reach.length));
    onDone();
  };

  return (
    <form className="tp-act" onSubmit={find} aria-label={W.setPlace} aria-busy={busy}>
      <Head icon="pin" name={W.setPlace} n={reach.length} />
      <label className="tp-field" htmlFor={id}>
        <span className="vh">{W.findHint}</span>
        <input
          id={id}
          value={where}
          placeholder={W.findHint}
          autoComplete="off"
          spellCheck={false}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens to be typed in
          autoFocus
          onChange={(e) => {
            setWhere(e.target.value);
            setTown(undefined);
            setError(undefined);
          }}
        />
        <button
          type="submit"
          className="k-icon-button"
          title={W.find}
          aria-label={W.find}
          disabled={busy || !where.trim()}
        >
          <Icon name="search" />
        </button>
      </label>
      {town ? (
        <p className="tp-found">
          <Icon name="pin" />
          <span>{townText(town)}</span>
          {siteOnly ? <Tip text={W.siteTown} /> : null}
        </p>
      ) : null}
      {error ? (
        <p className="tp-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="tp-act-foot">
        {accepts.length ? (
          <button
            type="button"
            className="tp-btn guess"
            onClick={() => {
              onHold(accepts, W.accepted(accepts.length));
              onDone();
            }}
          >
            <Icon name="check" />
            {W.acceptGuesses(accepts.length)}
          </button>
        ) : null}
        <span className="tp-fsp" />
        <button type="button" className="tp-btn" onClick={onDone}>
          {W.cancel}
        </button>
        <button
          type="button"
          className="tp-btn primary"
          disabled={!town || !reach.length}
          onClick={put}
        >
          {W.putHere(reach.length)}
        </button>
      </p>
    </form>
  );
};
