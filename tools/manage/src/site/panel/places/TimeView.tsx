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

import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { Chip, Hint, Menu, type MenuItem, Tip } from "../kit/parts.tsx";
import { mainOf, type Pin } from "../map/pins.ts";
import { Thumb as PictureThumb } from "../pictures/parts.tsx";
import { type Held, media, thumbOf } from "../pictures/model.ts";
import { TIME_WORDS as W } from "../words.ts";
import { ShiftTime, shortTime } from "./actions.tsx";
import { type ClockFix, type Stream, NO_CAMERA, oddTimes, streamsOf } from "./clocks.ts";
import { type Guesses, useGuesses } from "./guesses.ts";
import { type Spot, spotOf, spanOf, timeEdits } from "./model.ts";
import { type LatLon, usePlaceNames } from "./names.ts";
import { PlacePicker } from "./picker.tsx";
import { PlaceMap } from "./PlaceMap.tsx";
import { dayText, pointIn, type Row, rowsOf, rowsZone } from "./rows.ts";

/** What the view is given: the agreed seam with the picture views. */
export interface TimeViewProps {
  /** The pictures shown, filtered, with the edits waiting applied. */
  readonly pictures: readonly Picture[];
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
  /** Why each location history file that couldn't be read wasn't used. */
  readonly unread?: readonly string[];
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
  timed = false,
}: {
  readonly spot: Spot;
  readonly on: boolean;
  /** Says the time it shows now, as a column whose clock is off does. */
  readonly timed?: boolean;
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
      className={timed ? "tp-th timed" : "tp-th"}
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
      {timed && spot.taken ? (
        <small className="tp-th-time">{spot.taken.slice(11, 16)}</small>
      ) : null}
    </button>
  );
};

/** A camera's column head: its name, zone and count, and its clock's fix when it is off. */
const Head = ({
  stream,
  onApply,
  shifts,
  onDismiss,
  aside,
  allOn,
  onAll,
}: {
  readonly stream: Stream;
  /** Its fix was set aside with Not now: said so, not as a clock with nothing to compare. */
  readonly aside: boolean;
  readonly onApply: (fix: ClockFix) => void;
  /** How many of its pictures its fix would shift: those with a time that isn't far off. */
  readonly shifts: (fix: ClockFix) => number;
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
  const state = aside
    ? W.clockAside
    : stream.clock === "agrees"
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
            title={W.applyClockTip(shifts(fix))}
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

/** The map beside the columns: clusters to select or place together, and those far away. */
const TimeMap = ({
  spots,
  guesses,
  path,
  selected,
  onSelect,
  onHold,
}: {
  readonly spots: readonly Spot[];
  readonly guesses: ReadonlyMap<string, Guesses>;
  readonly path: PathAnswer | undefined;
  readonly selected: ReadonlySet<string>;
  readonly onSelect: (next: ReadonlySet<string>) => void;
  readonly onHold: (edits: readonly Held[], words: string) => void;
}) => {
  const pins = useMemo(() => pinsOf(spots, guesses), [spots, guesses]);
  const { far } = useMemo(() => mainOf(pins), [pins]);
  const [group, setGroup] = useState<{ ids: readonly string[]; at: LatLon }>();
  const [placing, setPlacing] = useState(false);
  const [focus, setFocus] = useState<LatLon>();
  // A guess not yet accepted is a pin on the map, but no place of the picture's own.
  const placed = new Set(pins.flatMap((p) => (p.kind === "guess" ? [] : [p.id])));
  const without = spots.filter((s) => !placed.has(s.picture.id));
  const byId = new Map(spots.map((s) => [s.picture.id, s]));
  const toggle = (id: string): void => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelect(next);
  };
  const chosen = spots.filter((s) => selected.has(s.picture.id));
  const names = (ids: readonly string[]): string =>
    ids
      .slice(0, GROUP_NAMES)
      .map((id) => byId.get(id)?.name ?? id)
      .join(", ") + (ids.length > GROUP_NAMES ? `, +${ids.length - GROUP_NAMES}` : "");
  return (
    <div className="tp-map">
      <PlaceMap
        pins={pins}
        picked={selected}
        path={path?.points ?? []}
        onPick={toggle}
        onCluster={(ids, at) => {
          setGroup({ ids, at });
          setPlacing(false);
        }}
        focus={focus}
      />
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
      {group ? (
        <section className="tp-group" aria-label={W.here(group.ids.length)}>
          <b>{W.here(group.ids.length)}</b>
          <span className="tp-fsp" />
          <button
            type="button"
            className="tp-btn tiny"
            onClick={() => onSelect(new Set([...selected, ...group.ids]))}
          >
            {W.selectThese}
          </button>
          <button
            type="button"
            className="tp-btn tiny"
            disabled={!chosen.length}
            aria-expanded={placing}
            onClick={() => setPlacing(!placing)}
          >
            {W.setPlaceHere}
          </button>
          <Tip text={W.setPlaceHereTip} />
          <button
            type="button"
            className="k-icon-button"
            aria-label={W.closeGroup}
            onClick={() => setGroup(undefined)}
          >
            <Icon name="close" />
          </button>
          <span className="tp-group-names">{names(group.ids)}</span>
          {placing && chosen.length ? (
            <PlacePicker
              spots={chosen}
              around={spots}
              guesses={guesses}
              point={group.at}
              onHold={onHold}
              onDone={() => setPlacing(false)}
            />
          ) : null}
        </section>
      ) : null}
      {far.length ? (
        <p className="tp-far">
          <span>{W.far}</span>
          {far.slice(0, GROUP_NAMES).map((p) => (
            <button
              key={p.id}
              type="button"
              className="k-chip"
              onClick={() => setFocus({ lat: p.lat, lon: p.lon })}
            >
              {byId.get(p.id)?.name ?? p.id}
            </button>
          ))}
          {far.length > GROUP_NAMES ? <span>{`+${far.length - GROUP_NAMES}`}</span> : null}
        </p>
      ) : null}
    </div>
  );
};

/** How many pictures' names a group lists. */
const GROUP_NAMES = 6;

/** The columns: a row an hour, each camera's pictures in its column, and where you were. */
/** The most columns the table fits at their least width before it scrolls sideways. */
export const COLUMNS_FIT = 4;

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
  aside,
  onHold,
  allSpots,
  guesses,
  shifts,
}: {
  readonly streams: readonly Stream[];
  /** The cameras whose fix was set aside, by key. */
  readonly aside: ReadonlySet<string>;
  readonly rows: readonly Row[];
  readonly zone: string;
  readonly path: PathAnswer | undefined;
  readonly location: boolean;
  readonly selected: ReadonlySet<string>;
  readonly onSelect: (next: ReadonlySet<string>) => void;
  readonly onOpen: (id: string) => void;
  readonly onApply: (stream: Stream, fix: ClockFix) => void;
  readonly shifts: (stream: Stream, fix: ClockFix) => number;
  readonly onDismiss: (stream: Stream, fix: ClockFix) => void;
  readonly onHold: (edits: readonly Held[], words: string) => void;
  /** Every picture in the view, for the places the album uses. */
  readonly allSpots: readonly Spot[];
  /** The page's guesses, so a day's place picker can offer to accept them. */
  readonly guesses: ReadonlyMap<string, Guesses>;
}) => {
  const span = streams.length + (location ? 2 : 1);
  // Days say their year when the rows span more than one.
  const years = new Set(rows.map((r) => r.day.slice(0, 4))).size > 1;
  // A day's Shift or Set place, open under its heading.
  const [tool, setTool] = useState<{
    readonly day: string;
    readonly kind: "shift" | "place";
    readonly spots: readonly Spot[];
  }>();
  const dayItems = (day: string): MenuItem[] => {
    const of = (s: Stream): Spot[] =>
      rows.filter((r) => r.day === day).flatMap((r) => r.cells.get(s.key) ?? []);
    const each = streams.map((s) => ({ s, spots: of(s) })).filter((c) => c.spots.length);
    const all = each.flatMap((c) => c.spots);
    return [
      {
        label: W.shiftDay(all.length),
        icon: "clock",
        onPick: () => setTool({ day, kind: "shift", spots: all }),
      },
      ...(each.length > 1
        ? each.map(({ s, spots }) => ({
            label: W.shiftCamera(s.key === NO_CAMERA ? W.noCamera : s.name, spots.length),
            icon: "camera" as const,
            onPick: () => setTool({ day, kind: "shift", spots }),
          }))
        : []),
      {
        label: W.placeDay(all.length),
        icon: "pin",
        onPick: () => setTool({ day, kind: "place", spots: all }),
      },
    ];
  };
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
    // A place is said once down a day's rows, and again where the next day starts.
    return named.map((n, i) => ({
      place: i && !rows[i]?.firstOfDay && named[i - 1]?.place === n.place ? "" : n.place,
      history: n.history,
    }));
  }, [rows, where, name]);
  const days: { day: string; rows: { r: Row; i: number }[] }[] = [];
  rows.forEach((r, i) => {
    if (r.firstOfDay || !days.length) days.push({ day: r.day, rows: [] });
    days.at(-1)?.rows.push({ r, i });
  });
  // The day headings stick under the camera headers, whose height their names and fixes set.
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => {
    const el = table.current;
    const head = el?.tHead;
    if (!el || !head) return undefined;
    const sized = new ResizeObserver(() =>
      el.style.setProperty("--tp-head-h", `${head.offsetHeight}px`),
    );
    sized.observe(head);
    return () => sized.disconnect();
  }, []);
  // Past this many columns they no longer fit at their least width: the table scrolls sideways.
  const columns = streams.length + (location ? 1 : 0);
  return (
    <div
      className="tp-scroll"
      {...(columns > COLUMNS_FIT ? { "data-many": "" } : {})}
      style={{ "--tp-columns": columns } as CSSProperties}
    >
      <table className="tp-cols" ref={table}>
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
                shifts={(fix) => shifts(s, fix)}
                onDismiss={(fix) => onDismiss(s, fix)}
                aside={aside.has(s.key)}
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
        {/* A day's rows are a group of their own, so its heading is the heading of just those. */}
        {days.map((day) => (
          <tbody key={day.day}>
            {day.rows.map(({ r, i }) => {
              const { place, history } = places[i] ?? { place: "", history: false };
              return [
                r.firstOfDay ? (
                  <tr key={`${r.day}-day`} className="tp-day">
                    <th scope="rowgroup" colSpan={span}>
                      <span className="tp-day-head">
                        {dayText(r.day, years)}
                        <Menu label={W.dayActions(dayText(r.day, years))} items={dayItems(r.day)} />
                      </span>
                    </th>
                  </tr>
                ) : null,
                r.firstOfDay && tool?.day === r.day ? (
                  <tr key={`${r.day}-tool`} className="tp-day-tool">
                    {/* Escape in the day's form closes it, the focus back on the day's menu. */}
                    {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape from anywhere in the form it holds */}
                    <td
                      colSpan={span}
                      onKeyDown={(e) => {
                        if (e.key !== "Escape" || e.defaultPrevented) return;
                        e.preventDefault();
                        e.stopPropagation();
                        e.currentTarget
                          .closest("tr")
                          ?.previousElementSibling?.querySelector<HTMLElement>("button")
                          ?.focus();
                        setTool(undefined);
                      }}
                    >
                      {tool.kind === "shift" ? (
                        <ShiftTime
                          spots={tool.spots}
                          onHold={onHold}
                          onDone={() => setTool(undefined)}
                        />
                      ) : (
                        <PlacePicker
                          spots={tool.spots}
                          around={allSpots}
                          guesses={guesses}
                          onHold={onHold}
                          onDone={() => setTool(undefined)}
                        />
                      )}
                    </td>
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
                          timed={s.fix !== undefined}
                          on={selected.has(p.picture.id)}
                          onToggle={() => toggle(p.picture.id)}
                          onOpen={() => onOpen(p.picture.id)}
                        />
                      ))}
                    </td>
                  ))}
                  {location ? (
                    <td className={history ? "tp-loc" : "tp-loc pics"}>
                      {place ? (
                        <Hint text={place} className="tp-loc-name">
                          <span>{place}</span>
                        </Hint>
                      ) : null}
                    </td>
                  ) : null}
                </tr>,
              ];
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
};

/**
 * The fixes set aside with Not now, by camera and size, for the page's life: leaving the view and
 * coming back doesn't offer them again.
 */
const setAside = new Set<string>();

/** Forgets the fixes set aside, for the tests. */
export const forgetAside = (): void => setAside.clear();

/** Time and place. */
export const TimeView = ({ pictures, onHold, selected, onSelect, onOpen }: TimeViewProps) => {
  const dock = useDock();
  const spots = useMemo(() => pictures.map(spotOf), [pictures]);
  const { guesses } = useGuesses(pictures);
  const path = usePath(spots);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set(setAside));
  const found = useMemo(() => streamsOf(spots, W.noCamera, path?.points ?? []), [spots, path]);
  // The cameras whose fix was set aside: each stands without it.
  const asideKeys = new Set(
    found.flatMap((s) => (s.fix && dismissed.has(`${s.key} ${s.fix.ms}`) ? [s.key] : [])),
  );
  const streams = useMemo(
    () =>
      found.map((s): Stream => {
        if (!s.fix || !dismissed.has(`${s.key} ${s.fix.ms}`)) return s;
        const { fix: _, ...rest } = s;
        return Object.assign(rest, { clock: "unknown" as const });
      }),
    [found, dismissed],
  );
  const zone = useMemo(() => rowsZone(streams), [streams]);
  const odd = useMemo(() => oddTimes(spots), [spots]);
  const { rows, untimed } = useMemo(() => rowsOf(streams, zone), [streams, zone]);
  // A camera with no picture in the rows has no column: its pictures are among those without a time.
  const timed = streams.filter((s) => rows.some((r) => r.cells.has(s.key)));

  // Panel: one column at a time. Wide: every column, the map on Map. Full: the map beside.
  const [one, setOne] = useState<string>();
  const [mapOn, setMapOn] = useState<boolean>();
  // A camera a filter took away is no column to stay on: the first one there is, then.
  const stays = one === LOCATION || one === MAP || timed.some((s) => s.key === one);
  const shownOne = (stays ? one : undefined) ?? timed[0]?.key ?? LOCATION;
  const map = dock === "panel" ? shownOne === MAP : (mapOn ?? dock === "full");

  // Both are offered only beside a fix.
  /** The edits a camera's fix makes: one for each picture it would shift. */
  const fixEdits = (s: Stream, fix: ClockFix): Held[] =>
    // A clock far off (1970, 2031) is its own error: the camera's fix leaves it for a look.
    timeEdits(
      s.spots.filter((p) => !odd.includes(p)),
      {
        kind: "clock",
        ms: fix.ms,
        ...(fix.zone ? { zone: fix.zone } : {}),
      },
    );
  const apply = (s: Stream, fix: ClockFix): void => {
    const edits = fixEdits(s, fix);
    // Every picture's time far off leaves nothing to shift: said, and nothing held.
    onHold(edits, edits.length ? W.clockApplied(s.name, edits.length) : W.clockNone(s.name));
  };
  const dismiss = (s: Stream, fix: ClockFix): void => {
    setAside.add(`${s.key} ${fix.ms}`);
    setDismissed(new Set(setAside));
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
  // With no picture that has a time there are no rows: a line says so, where an empty table
  // would say nothing. Those with no time are still a chip above, to select and set one.
  const columns = !rows.length ? (
    <p className="tp-quiet">{W.empty}</p>
  ) : (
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
      shifts={(s, fix) => fixEdits(s, fix).length}
      onDismiss={dismiss}
      aside={asideKeys}
      onHold={onHold}
      allSpots={spots}
      guesses={guesses}
    />
  );
  const mapPart = (
    <TimeMap
      spots={spots}
      guesses={guesses}
      path={path}
      selected={selected}
      onSelect={onSelect}
      onHold={onHold}
    />
  );
  // Escape clears the selection, unless something nearer (a field, a menu, a form) took it.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || e.defaultPrevented || !selected.size) return;
    const at = e.target as HTMLElement;
    if (at.closest("input, textarea, select, form, [role=menu]")) return;
    onSelect(new Set());
  };
  if (!spots.length) return <p className="tp-quiet">{W.empty}</p>;
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape from any of its parts
    <section className="tp" data-dock={dock} aria-label={W.view} onKeyDown={onKey}>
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
        {odd.length ? (
          <button
            type="button"
            className="tp-chip odd"
            title={W.oddTip}
            onClick={() => onSelect(new Set([...selected, ...odd.map((s) => s.picture.id)]))}
          >
            <Chip icon="alert">{W.oddCount(odd.length)}</Chip>
          </button>
        ) : null}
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
      {path?.unread?.map((why) => (
        <p key={why} className="tp-quiet">
          {W.historyUnread(why)}
        </p>
      ))}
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
