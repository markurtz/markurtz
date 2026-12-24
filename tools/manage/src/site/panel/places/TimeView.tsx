// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Time and place, the third view of the pictures: each camera a column and your location history
 * beside them, time going down a row an hour, so a clock that disagrees shows at a glance.
 *
 * - A camera whose clock is off is tinted, with the shift and zone that line it up with the
 *   others (hover: the shared moments behind it). Apply shifts all its pictures; to shift only
 *   some, select them and use Shift time.
 * - Panel shows one column at a time, with a switch of cameras, Location and Map. Wide shows every
 *   column, and the map beside them on Map. Full shows the map beside them from the start.
 * - The map shows the pictures with a place as numbered clusters along your route, a best guess
 *   drawn dashed, and a chip with how many have no place, which selects them.
 *
 * The pictures come filtered and with the edits waiting applied; the selection is the views'
 * own, so the bulk bar acts on what is picked here. Nothing is written: every change waits for
 * Publish with the rest.
 *
 * @module
 */

import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { Chip, Hint, Tip } from "../kit/parts.tsx";
import type { Pin } from "../map/pins.ts";
import { Thumb as PictureThumb } from "../pictures/parts.tsx";
import { type Held, media, thumbOf } from "../pictures/model.ts";
import { TIME_WORDS as W } from "../words.ts";
import { shortTime } from "./actions.tsx";
import { type ClockFix, type Stream, NO_CAMERA, streamsOf } from "./clocks.ts";
import { type Guesses, useGuesses } from "./guesses.ts";
import { type Spot, spotOf, spanOf, timeEdits } from "./model.ts";
import { usePlaceNames } from "./names.ts";
import { PlaceMap } from "./PlaceMap.tsx";
import { dayText, pointIn, type Row, rowsOf, rowsZone } from "./rows.ts";

/** What the view is given: the agreed seam with the picture views. */
export interface TimeViewProps {
  /** The pictures shown, filtered, with the edits waiting applied. */
  readonly pictures: readonly Picture[];
  readonly held: readonly Held[];
  readonly onHold: (edits: readonly Held[], words: string) => void;
  readonly selected: ReadonlySet<string>;
  readonly onSelect: (next: ReadonlySet<string>) => void;
  /** Opens one picture. */
  readonly onOpen: (id: string) => void;
}

/** The location history over some days, as the places routes give it. */
interface PathAnswer {
  readonly timeline: boolean;
  readonly points: readonly (readonly [number, number, number])[];
}

/** The Location column's key in the Panel's switch. */
const LOCATION = "\u0000location";
/** The map's key in the Panel's switch. */
const MAP = "\u0000map";

/** A zone as a header says it, with a true minus. */
const zoneText = (zone: string | undefined): string => (zone ? zone.replace("-", "−") : W.zoneNone);

/** The location history's path over the pictures' days, when there is one. */
const usePath = (spots: readonly Spot[]): PathAnswer | undefined => {
  const span = useMemo(() => spanOf(spots), [spots]);
  const from = span?.from;
  const to = span?.to;
  const [path, setPath] = useState<PathAnswer>();
  useEffect(() => {
    if (from === undefined || to === undefined) return undefined;
    let live = true;
    void (async () => {
      try {
        const got = await media<PathAnswer>(`/places/path?from=${from}&to=${to}`, undefined);
        if (live) setPath(got);
      } catch {
        // No history is the same as none: the column says so.
        if (live) setPath({ timeline: false, points: [] });
      }
    })();
    return () => {
      live = false;
    };
  }, [from, to]);
  return path;
};

/** One picture in a cell: a small thumbnail that selects, and opens on Enter or a double click. */
const Thumb = ({
  spot,
  on,
  onToggle,
  onOpen,
}: {
  readonly spot: Spot;
  readonly on: boolean;
  readonly onToggle: () => void;
  readonly onOpen: () => void;
}) => {
  const src = thumbOf(spot.picture);
  const when = spot.taken ? shortTime(spot.taken, spot.zone) : W.noTime;
  const key = (e: KeyboardEvent): void => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    onOpen();
  };
  return (
    <button
      type="button"
      className="tp-th"
      aria-pressed={on}
      aria-label={`${spot.name}, ${when}`}
      title={`${spot.name} · ${when}`}
      onClick={onToggle}
      onDoubleClick={onOpen}
      onKeyDown={key}
    >
      {src || spot.picture.cloud?.preview ? (
        <PictureThumb picture={spot.picture} className="tp-img" />
      ) : (
        <Icon name="image" />
      )}
    </button>
  );
};

/** A camera's column head: its name, zone and count, and its clock's fix when it is off. */
const Head = ({
  stream,
  onApply,
  onDismiss,
  allOn,
  onAll,
}: {
  readonly stream: Stream;
  readonly onApply: (fix: ClockFix) => void;
  readonly onDismiss: (fix: ClockFix) => void;
  readonly allOn: boolean;
  readonly onAll: (on: boolean) => void;
}) => {
  const { fix } = stream;
  const why = fix
    ? fix.by === "track"
      ? W.clockWhyTrack(fix.met ?? 0)
      : [
          W.clockWhy(fix.moments.length, fix.against),
          fix.moments
            .slice(0, 4)
            .map((m) => `${m.own.name} ≈ ${m.ref.name}`)
            .join("; "),
        ].join(" ")
    : undefined;
  // How its clock stands, in words, when it isn't off.
  const state =
    stream.clock === "agrees"
      ? W.clockAgrees
      : stream.clock === "ref"
        ? W.clockRef
        : stream.clock === "unknown"
          ? stream.zone
            ? W.clockUnknown
            : W.clockNoZone
          : undefined;
  return (
    <th scope="col" className={fix ? "tp-cam off" : "tp-cam"}>
      <span className="tp-cam-name">
        <label className="tp-all" title={stream.name}>
          <input
            type="checkbox"
            checked={allOn}
            aria-label={`${W.select(stream.name)}`}
            onChange={(e) => onAll(e.target.checked)}
          />
          <Icon name="camera" />
          <b>{stream.name}</b>
        </label>
        <small>{`${zoneText(stream.zone)} · ${stream.spots.length}`}</small>
      </span>
      {fix ? (
        <span className="tp-fix">
          <span className="tp-fix-val">
            <Hint text={why ?? ""}>
              <Icon name="spark" />
            </Hint>
            {W.clockOff(fix.ms, fix.zone ? zoneText(fix.zone) : undefined)}
          </span>
          <button
            type="button"
            className="tp-btn tiny primary"
            title={W.applyClockTip(stream.spots.length)}
            onClick={() => onApply(fix)}
          >
            {W.applyClock}
          </button>
          <button
            type="button"
            className="k-icon-button"
            aria-label={W.dismiss}
            title={W.dismiss}
            onClick={() => onDismiss(fix)}
          >
            <Icon name="close" />
          </button>
        </span>
      ) : state ? (
        <small className="tp-clock">{state}</small>
      ) : null}
    </th>
  );
};

/** The pins for the map: a place from the file or typed, a moved one waiting, a guess dashed. */
const pinsOf = (spots: readonly Spot[], guesses: ReadonlyMap<string, Guesses>): Pin[] =>
  spots.flatMap((s): Pin[] => {
    if (s.lat !== undefined && s.lon !== undefined) {
      const own = s.picture.stack?.facts ?? s.picture.facts;
      const moved = own.lat !== s.lat || own.lon !== s.lon;
      return [{ id: s.picture.id, lat: s.lat, lon: s.lon, kind: moved ? "moved" : "known" }];
    }
    const at = guesses.get(s.picture.id)?.place?.at;
    return at ? [{ id: s.picture.id, lat: at.lat, lon: at.lon, kind: "guess" }] : [];
  });

/** The map beside the columns, with how many have no place. */
const TimeMap = ({
  spots,
  guesses,
  path,
  selected,
  onSelect,
}: {
  readonly spots: readonly Spot[];
  readonly guesses: ReadonlyMap<string, Guesses>;
  readonly path: PathAnswer | undefined;
  readonly selected: ReadonlySet<string>;
  readonly onSelect: (next: ReadonlySet<string>) => void;
}) => {
  const pins = useMemo(() => pinsOf(spots, guesses), [spots, guesses]);
  const placed = new Set(pins.map((p) => p.id));
  const without = spots.filter((s) => !placed.has(s.picture.id));
  const toggle = (id: string): void => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelect(next);
  };
  return (
    <div className="tp-map">
      <PlaceMap pins={pins} picked={selected} path={path?.points ?? []} onPick={toggle} />
      {without.length ? (
        <button
          type="button"
          className="tp-map-chip"
          title={W.selectWithout}
          onClick={() => onSelect(new Set([...selected, ...without.map((s) => s.picture.id)]))}
        >
          <Icon name="pin" />
          {W.noPlaceCount(without.length)}
        </button>
      ) : null}
    </div>
  );
};

/** The columns: a row an hour, each camera's pictures in its column, and where you were. */
const Columns = ({
  streams,
  rows,
  zone,
  path,
  location,
  selected,
  onSelect,
  onOpen,
  onApply,
  onDismiss,
}: {
  readonly streams: readonly Stream[];
  readonly rows: readonly Row[];
  readonly zone: string;
  readonly path: PathAnswer | undefined;
  readonly location: boolean;
  readonly selected: ReadonlySet<string>;
  readonly onSelect: (next: ReadonlySet<string>) => void;
  readonly onOpen: (id: string) => void;
  readonly onApply: (stream: Stream, fix: ClockFix) => void;
  readonly onDismiss: (stream: Stream, fix: ClockFix) => void;
}) => {
  // Where the location history puts you each hour, else where most of that hour's pictures are.
  const where = useMemo(
    () =>
      new Map(
        rows.map((r) => {
          const fromPath = path?.points.length ? pointIn(path.points, r.from) : undefined;
          if (fromPath) return [r.key, { at: fromPath, history: true }] as const;
          const placed = [...r.cells.values()]
            .flat()
            .find((s) => s.lat !== undefined && s.lon !== undefined);
          return [
            r.key,
            placed
              ? { at: { lat: placed.lat as number, lon: placed.lon as number }, history: false }
              : undefined,
          ] as const;
        }),
      ),
    [rows, path],
  );
  const name = usePlaceNames(
    useMemo(() => [...where.values()].flatMap((w) => (w ? [w.at] : [])), [where]),
  );
  const toggle = (id: string): void => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelect(next);
  };
  const setAll = (stream: Stream, on: boolean): void => {
    const next = new Set(selected);
    for (const s of stream.spots) {
      if (on) next.add(s.picture.id);
      else next.delete(s.picture.id);
    }
    onSelect(next);
  };
  // A place is named where it changes from the row above; below it, the column runs on.
  const places = useMemo(() => {
    const named = rows.map((r) => {
      const w = where.get(r.key);
      return { place: w ? name(w.at) : "", history: w?.history === true };
    });
    return named.map((n, i) => ({
      place: i && named[i - 1]?.place === n.place ? "" : n.place,
      history: n.history,
    }));
  }, [rows, where, name]);
  return (
    <div className="tp-scroll">
      <table className="tp-cols">
        <caption className="vh">{W.view}</caption>
        <thead>
          <tr>
            <th scope="col" className="tp-hr">
              <Hint text={`${W.zoneOfRows}: ${zoneText(zone)}`}>{zoneText(zone)}</Hint>
            </th>
            {streams.map((s) => (
              <Head
                key={s.key}
                stream={s}
                allOn={s.spots.length > 0 && s.spots.every((p) => selected.has(p.picture.id))}
                onAll={(on) => setAll(s, on)}
                onApply={(fix) => onApply(s, fix)}
                onDismiss={(fix) => onDismiss(s, fix)}
              />
            ))}
            {location ? (
              <th scope="col" className="tp-loc-h" aria-label={W.location}>
                <span className="tp-cam-name">
                  <span className="tp-all">
                    <Icon name="pin" />
                    <b>{W.location}</b>
                  </span>
                  <small>
                    {path?.timeline ? W.history : W.fromPictures}
                    <Tip text={path?.timeline ? W.locationTip : W.noHistory} />
                  </small>
                </span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const { place, history } = places[i] ?? { place: "", history: false };
            return [
              r.firstOfDay ? (
                <tr key={`${r.day}-day`} className="tp-day">
                  <th scope="rowgroup" colSpan={streams.length + (location ? 2 : 1)}>
                    {dayText(r.day)}
                  </th>
                </tr>
              ) : null,
              <tr key={r.key}>
                <th scope="row" className="tp-hr">
                  {W.hour(r.hour)}
                </th>
                {streams.map((s) => (
                  <td key={s.key} className={s.fix ? "off" : undefined}>
                    {(r.cells.get(s.key) ?? []).map((p) => (
                      <Thumb
                        key={p.picture.id}
                        spot={p}
                        on={selected.has(p.picture.id)}
                        onToggle={() => toggle(p.picture.id)}
                        onOpen={() => onOpen(p.picture.id)}
                      />
                    ))}
                  </td>
                ))}
                {location ? (
                  <td className={history ? "tp-loc" : "tp-loc pics"}>
                    {place ? <span title={place}>{place}</span> : null}
                  </td>
                ) : null}
              </tr>,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
};

/** Time and place. */
export const TimeView = ({ pictures, onHold, selected, onSelect, onOpen }: TimeViewProps) => {
  const dock = useDock();
  const spots = useMemo(() => pictures.map(spotOf), [pictures]);
  const guesses = useGuesses(pictures);
  const path = usePath(spots);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const streams = useMemo(
    () =>
      streamsOf(spots, W.noCamera, path?.points ?? []).map((s): Stream => {
        if (!s.fix || !dismissed.has(`${s.key} ${s.fix.ms}`)) return s;
        const { fix: _, ...rest } = s;
        return Object.assign(rest, { clock: "unknown" as const });
      }),
    [spots, dismissed, path],
  );
  const zone = useMemo(() => rowsZone(streams), [streams]);
  const { rows, untimed } = useMemo(() => rowsOf(streams, zone), [streams, zone]);
  // A camera with no picture in the rows has no column: its pictures are among those without a time.
  const timed = streams.filter((s) => rows.some((r) => r.cells.has(s.key)));

  // Panel: one column at a time. Wide: every column, the map on Map. Full: the map beside.
  const [one, setOne] = useState<string>();
  const [mapOn, setMapOn] = useState<boolean>();
  const shownOne = one ?? timed[0]?.key ?? LOCATION;
  const map = dock === "panel" ? shownOne === MAP : (mapOn ?? dock === "full");

  // Both are offered only beside a fix.
  const apply = (s: Stream, fix: ClockFix): void => {
    const edits = timeEdits(s.spots, {
      kind: "clock",
      ms: fix.ms,
      ...(fix.zone ? { zone: fix.zone } : {}),
    });
    onHold(edits, W.clockApplied(s.name, edits.length));
  };
  const dismiss = (s: Stream, fix: ClockFix): void => {
    setDismissed(new Set([...dismissed, `${s.key} ${fix.ms}`]));
  };

  const cols =
    dock === "panel"
      ? shownOne === LOCATION || shownOne === MAP
        ? []
        : timed.filter((s) => s.key === shownOne)
      : timed;
  // One camera by itself shows only its own hours.
  const shownRows =
    dock === "panel" && cols.length === 1
      ? rows
          .filter((r) => r.cells.has(cols[0]?.key ?? ""))
          .map((r, i, all) =>
            Object.assign({}, r, { firstOfDay: i === 0 || all[i - 1]?.day !== r.day }),
          )
      : rows;
  const columns = (
    <Columns
      streams={cols}
      rows={shownRows}
      zone={zone}
      path={path}
      location={dock !== "panel" || shownOne === LOCATION}
      selected={selected}
      onSelect={onSelect}
      onOpen={onOpen}
      onApply={apply}
      onDismiss={dismiss}
    />
  );
  const mapPart = (
    <TimeMap spots={spots} guesses={guesses} path={path} selected={selected} onSelect={onSelect} />
  );
  if (!spots.length) return <p className="tp-quiet">{W.empty}</p>;
  return (
    <section className="tp" data-dock={dock} aria-label={W.view}>
      <div className="tp-switch" role="toolbar" aria-label={W.camerasSwitch}>
        {dock === "panel" ? (
          <>
            {timed.map((s) => (
              <button
                key={s.key}
                type="button"
                className="tp-chip"
                aria-pressed={shownOne === s.key}
                onClick={() => setOne(s.key)}
              >
                <Chip icon="camera" on={shownOne === s.key}>
                  {s.key === NO_CAMERA ? W.noCamera : s.name}
                </Chip>
                {s.fix ? (
                  <>
                    <i className="tp-dot" aria-hidden="true" />
                    <span className="vh">{`, ${W.clockOffShort}`}</span>
                  </>
                ) : null}
              </button>
            ))}
            <button
              type="button"
              className="tp-chip"
              aria-pressed={shownOne === LOCATION}
              onClick={() => setOne(LOCATION)}
            >
              <Chip icon="pin" on={shownOne === LOCATION}>
                {W.location}
              </Chip>
            </button>
          </>
        ) : null}
        {dock === "panel" ? null : (
          <span className="tp-sum">
            {W.summary(spots.length, timed.length)}
            {timed.some((s) => s.fix) ? <Tip text={W.clockOffTip} /> : null}
          </span>
        )}
        <span className="tp-fsp" />
        {untimed.length ? (
          <button
            type="button"
            className="tp-chip"
            title={W.noTimeTip}
            onClick={() => onSelect(new Set([...selected, ...untimed.map((s) => s.picture.id)]))}
          >
            <Chip icon="clock">{W.noTimeCount(untimed.length)}</Chip>
          </button>
        ) : null}
        <button
          type="button"
          className="tp-chip"
          aria-pressed={map}
          onClick={() => (dock === "panel" ? setOne(map ? undefined : MAP) : setMapOn(!map))}
        >
          <Chip icon="map" on={map}>
            {W.map}
          </Chip>
        </button>
      </div>
      {dock === "panel" ? (
        map ? (
          mapPart
        ) : (
          columns
        )
      ) : (
        <div className={map ? "tp-split" : "tp-one"}>
          {columns}
          {map ? mapPart : null}
        </div>
      )}
    </section>
  );
};
