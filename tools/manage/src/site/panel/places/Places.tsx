// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Places and times, a screen of the Pictures row, shown Wide: the page's pictures on a map and in
 * a table, and what to do to the ones picked: put them at a town, fill their places from the
 * location history, shift their time, or give them a time zone. Nothing is written here: each
 * change waits for Save edits with every other edit to the photo files.
 *
 * @module
 */

import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { parseShift, zoneFor } from "../../../meta/times.ts";
import type { Pin } from "../map/pins.ts";
import { useScreen } from "../pictures/Details.tsx";
import { type Held, media, withHeld } from "../pictures/model.ts";
import { PLACE_WORDS as W } from "../words.ts";
import {
  fillEdits,
  keepWords,
  parsePoint,
  placeEdits,
  placeText,
  type Spot,
  spanOf,
  spotOf,
  type Suggestion,
  type Town,
  timeEdits,
  timeText,
  townText,
} from "./model.ts";
import { PlaceMap } from "./PlaceMap.tsx";

/** What the screen is given. */
export interface PlacesProps {
  /** The page's pictures, as their files have them. */
  readonly pictures: readonly Picture[];
  /** The edits waiting for Save edits, laid over the pictures here. */
  readonly held: readonly Held[];
  /** Adds edits to those waiting, and says so. */
  readonly onHold: (edits: readonly Held[], said: string) => void;
  readonly onBack: () => void;
}

/** The pictures with files here: this screen edits only those. */
const withFiles = (spots: readonly Spot[]): Spot[] => spots.filter((s) => s.files.length);

/** A clock reading to check a zone's name against. */
const ANY_TIME = "2000-01-01 12:00:00";

/** The location history over some days, as the places routes give it. */
interface PathAnswer {
  readonly timeline: boolean;
  readonly points: readonly (readonly [number, number, number])[];
  readonly unread?: readonly string[];
}

/** A labeled text box with its help, for the actions. */
const Box = ({
  label,
  help,
  value,
  onChange,
}: {
  readonly label: string;
  readonly help: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) => {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        aria-describedby={`${id}-help`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${id}-help`} className="field-help">
        {help}
      </p>
    </div>
  );
};

/** Places and times for the pictures of a page. */
export const Places = ({ pictures, held, onHold, onBack }: PlacesProps) => {
  const heading = useScreen(onBack);
  const hid = useId();
  const keepName = useId();
  const spots = useMemo(() => pictures.map((p) => spotOf(withHeld(p, held))), [pictures, held]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = spots.filter((s) => picked.has(s.picture.id));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const [error, setError] = useState<string>();

  // The pins: a place that waits for Save edits is drawn as moved.
  const pins = useMemo(
    () =>
      spots.flatMap((s, i): Pin[] => {
        if (s.lat === undefined || s.lon === undefined) return [];
        const was = spotOf(pictures[i] as Picture);
        const kind = was.lat === s.lat && was.lon === s.lon ? "known" : "moved";
        return [{ id: s.picture.id, lat: s.lat, lon: s.lon, kind }];
      }),
    [spots, pictures],
  );

  // The location history: whether there is one, then its path over the pictures' days.
  const [history, setHistory] = useState<PathAnswer>();
  const [showPath, setShowPath] = useState(false);
  const span = useMemo(() => spanOf(spots), [spots]);
  useEffect(() => {
    let live = true;
    const query = showPath && span ? `?from=${span.from}&to=${span.to}` : "";
    media<PathAnswer>(`/places/path${query}`, undefined)
      .then((got) => live && setHistory(got))
      .catch((e: unknown) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [showPath, span]);

  const toggle = (id: string): void =>
    setPicked((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Runs a step, saying what went wrong if it does. */
  const doing = async (what: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(undefined);
    setSaid(undefined);
    try {
      await what();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Holds some edits for Save edits, or says nothing changes. */
  const hold = (edits: readonly Held[]): void => {
    if (!edits.length) {
      setSaid(W.noChange);
      return;
    }
    // The row says it, above this screen.
    onHold(edits, W.held(edits.length));
  };

  // Place: a town found by name, or a point typed.
  const [where, setWhere] = useState("");
  const [town, setTown] = useState<Town>();
  const find = (e: FormEvent): void => {
    e.preventDefault();
    const q = where.trim();
    if (!q || busy) return;
    void doing(async () => {
      const point = parsePoint(q);
      const got = point
        ? await media<{ town: Town | null }>(
            `/places/near?lat=${point.lat}&lon=${point.lon}`,
            undefined,
          )
        : await media<{ town: Town | null }>(
            `/places/town?${new URLSearchParams({ q })}`,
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

  // Fill places: what the location history and the neighbors say, looked at first.
  const [found, setFound] = useState<{ edits: Held[]; gaps: number }>();
  const fill = (): void =>
    void doing(async () => {
      const asked = withFiles(chosen);
      const got = await media<{ suggestions: Suggestion[]; gaps: number[] }>("/places/fill", {
        kind: "places",
        targets: asked.map((s) => s.files),
        context: withFiles(spots)
          .filter((s) => !picked.has(s.picture.id))
          .flatMap((s) => s.files),
      });
      setFound({ edits: fillEdits(asked, got.suggestions), gaps: got.gaps.length });
    });

  // Time: a shift, or a zone.
  const [shift, setShift] = useState("");
  const [zone, setZone] = useState("");
  const [keep, setKeep] = useState<"moment" | "clock">("moment");
  const shiftIt = (e: FormEvent): void => {
    e.preventDefault();
    const ms = parseShift(shift);
    if (ms === undefined || ms === 0) {
      setError(W.badShift);
      return;
    }
    hold(timeEdits(chosen, { kind: "shift", ms }));
  };
  const zoneIt = (e: FormEvent): void => {
    e.preventDefault();
    const op = { kind: "zone" as const, zone: zone.trim(), keep };
    // An offset, or a zone name this machine knows.
    if (zoneFor(op.zone, ANY_TIME) === undefined) {
      setError(W.badZone);
      return;
    }
    hold(timeEdits(chosen, op));
  };
  const zoneFromPlace = (): void =>
    void doing(async () => {
      const placed = withFiles(chosen).filter(
        (s): s is Spot & { lat: number; lon: number; taken: string } =>
          s.lat !== undefined && s.lon !== undefined && s.taken !== undefined,
      );
      if (!placed.length) {
        setSaid(W.noChange);
        return;
      }
      const got = await media<{ names: (string | null)[] }>("/places/zones", {
        points: placed.map((s) => ({
          lat: s.lat,
          lon: s.lon,
          taken: s.taken,
          ...(s.zone ? { zone: s.zone } : {}),
        })),
      });
      hold(
        placed.flatMap((s, i) => {
          const name = got.names[i];
          if (!name) return [];
          const op = { kind: "zone" as const, zone: name, keep };
          return timeEdits([s], op, W.zonedFromPlace(name, keepWords(keep)));
        }),
      );
    });

  // A place by name only, such as a town typed in another app, has no point to pin.
  const unpinned = spots.filter(
    (s) => s.lat === undefined && (s.town !== undefined || s.country !== undefined),
  ).length;
  const cloudOnly = chosen.length - withFiles(chosen).length;
  const none = !withFiles(chosen).length || busy;
  return (
    <section className="pl" aria-labelledby={hid} aria-busy={busy}>
      <button type="button" className="action" onClick={onBack}>
        {W.back}
      </button>
      <h3 id={hid} className="live-head" tabIndex={-1} ref={heading}>
        {W.heading}
      </h3>
      <div className="pl-look">
        <div className="pl-where">
          <PlaceMap
            pins={pins}
            picked={picked}
            path={showPath ? (history?.points ?? []) : []}
            onPick={toggle}
          />
          {unpinned ? <p className="quiet">{W.namedOnly(unpinned)}</p> : null}
          {history?.timeline === false ? (
            <p className="quiet">{W.historyNone}</p>
          ) : history ? (
            <label className="pic-check">
              <input
                type="checkbox"
                checked={showPath}
                onChange={(e) => setShowPath(e.target.checked)}
              />
              {W.history}
            </label>
          ) : null}
          {showPath && history?.unread?.length ? (
            <p className="quiet">{W.historyUnread(history.unread)}</p>
          ) : showPath && history?.timeline && span && !history.points.length ? (
            <p className="quiet">{W.historyEmpty}</p>
          ) : null}
        </div>
        <div className="pl-table">
          <table>
            <caption className="vh">{W.table}</caption>
            <thead>
              <tr>
                <th scope="col">
                  <input
                    type="checkbox"
                    aria-label={W.pickAll}
                    checked={spots.length > 0 && picked.size === spots.length}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked ? new Set(spots.map((s) => s.picture.id)) : new Set(),
                      )
                    }
                  />
                </th>
                <th scope="col">{W.picture}</th>
                <th scope="col">{W.time}</th>
                <th scope="col">{W.place}</th>
              </tr>
            </thead>
            <tbody>
              {spots.map((s) => (
                <tr key={s.picture.id} aria-selected={picked.has(s.picture.id)}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={W.pickOne(s.name)}
                      checked={picked.has(s.picture.id)}
                      onChange={() => toggle(s.picture.id)}
                    />
                  </td>
                  <th scope="row">{s.name}</th>
                  <td>{timeText(s)}</td>
                  <td>{placeText(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <output>{W.picked(picked.size, spots.length)}</output>
      {cloudOnly ? <p className="quiet">{W.cloudOnly(cloudOnly)}</p> : null}
      <div className="pl-tools">
        <form onSubmit={find} aria-label={W.setPlace}>
          <Box label={W.setPlace} help={W.placeHelp} value={where} onChange={setWhere} />
          <div className="pic-actions">
            <button
              type="submit"
              className="action"
              aria-disabled={busy || undefined}
              disabled={!where.trim()}
            >
              {W.find}
            </button>
            {town ? (
              <button
                type="button"
                className="action"
                data-primary
                disabled={none}
                onClick={() => hold(placeEdits(chosen, town))}
              >
                {W.putHere(withFiles(chosen).length)}
              </button>
            ) : null}
          </div>
          {town ? <output className="quiet">{townText(town)}</output> : null}
        </form>
        {history?.timeline ? (
          <div className="pl-fill">
            <button type="button" className="action" disabled={none} onClick={fill}>
              {W.fill}
            </button>
            {found ? (
              <>
                <p>{W.fillSays(found.edits.length, found.gaps)}</p>
                {found.edits.length ? (
                  <>
                    <ul className="checks">
                      {found.edits.map((h) => (
                        <li key={h.title}>{h.title}</li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      className="action"
                      data-primary
                      onClick={() => {
                        hold(found.edits);
                        setFound(undefined);
                      }}
                    >
                      {W.keepFound(found.edits.length)}
                    </button>
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
        <form onSubmit={shiftIt} aria-label={W.shift}>
          <Box label={W.shift} help={W.shiftHelp} value={shift} onChange={setShift} />
          <button type="submit" className="action" disabled={none || !shift.trim()}>
            {W.shiftIt}
          </button>
        </form>
        <form onSubmit={zoneIt} aria-label={W.zone}>
          <Box label={W.zone} help={W.zoneHelp} value={zone} onChange={setZone} />
          <fieldset className="pl-keep">
            <legend className="vh">{W.zone}</legend>
            {(["moment", "clock"] as const).map((k) => (
              <label key={k} className="pic-check">
                <input
                  type="radio"
                  name={keepName}
                  checked={keep === k}
                  onChange={() => setKeep(k)}
                />
                {k === "moment" ? W.keepMomentHelp : W.keepClockHelp}
              </label>
            ))}
          </fieldset>
          <div className="pic-actions">
            <button type="submit" className="action" disabled={none || !zone.trim()}>
              {W.setZone}
            </button>
            <button type="button" className="action" disabled={none} onClick={zoneFromPlace}>
              {W.fromPlace}
            </button>
          </div>
        </form>
      </div>
      {said ? <output>{said}</output> : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
};
