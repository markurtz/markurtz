// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one Time tool, for the pictures picked: set an exact time (the rest move with the first),
 * shift by an amount, set the zone keeping the moment or keeping the clock reading, take the zone
 * from each picture's place, or line a camera up with the phone from one pair of pictures of the
 * same moment. Before and after show as you type; Add to Changes collects one change a picture
 * for the one review.
 *
 * @module
 */

import { useMemo, useState } from "react";
import { answer, api, type Picture } from "../api.ts";
import { editsOf, layOver, type Laid, namedPictures, waitingOn } from "../places/model.ts";
import { SidePanel } from "../shared/Dialog.tsx";
import { zoneUsed } from "../shared/zone.ts";
import { useShell } from "../shell/context.ts";
import { nameOf, useMedia, usePicked } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import {
  cameraOf,
  type Keep,
  keepsZone,
  type Moved,
  moveTimes,
  pairShift,
  parseLocal,
  parseShift,
  shiftText,
  type TimeOp,
  timeChanges,
  whenText,
  zoneFor,
} from "./model.ts";
import "./time.css";

/** The tool's modes, in order. */
export const MODES = [
  ["exact", "Set time"],
  ["shift", "Shift"],
  ["zone", "Zone"],
  ["place", "Zone from place"],
  ["pair", "Line up"],
] as const;

/** One of the modes. */
export type Mode = (typeof MODES)[number][0];

/** How many before-and-after rows show; the rest are counted. */
export const SHOWN_ROWS = 8;

/** The pair the Line up mode uses: the camera's picture and the phone's. */
const pairOf = (picked: readonly Laid[], phone: string | undefined) => {
  if (picked.length !== 2) return undefined;
  const [a, b] = picked as [Laid, Laid];
  if (cameraOf(a.picture) === cameraOf(b.picture)) return undefined;
  // The second picked is the phone until told otherwise.
  return phone === a.picture.id ? { camera: b, phone: a } : { camera: a, phone: b };
};

/** Keep the moment or the clock reading. */
const KeepChoice = (props: { readonly keep: Keep; readonly onKeep: (keep: Keep) => void }) => (
  <fieldset className="time-keep">
    <legend className="vh">Keep</legend>
    <label>
      <input
        type="radio"
        name="keep"
        checked={props.keep === "moment"}
        onChange={() => props.onKeep("moment")}
      />
      Keep the moment (the clock reading moves)
    </label>
    <label>
      <input
        type="radio"
        name="keep"
        checked={props.keep === "clock"}
        onChange={() => props.onKeep("clock")}
      />
      Keep the clock reading
    </label>
  </fieldset>
);

/** The before and after of a move. */
const BeforeAfter = ({ moved }: { readonly moved: readonly Moved[] }) => (
  <table className="time-moves">
    <caption className="vh">Before and after</caption>
    <thead>
      <tr>
        <th scope="col">Picture</th>
        <th scope="col">Before</th>
        <th scope="col">After</th>
      </tr>
    </thead>
    <tbody>
      {moved.slice(0, SHOWN_ROWS).map((m) => (
        <tr key={m.picture.id}>
          <th scope="row">{nameOf(m.picture)}</th>
          <td>{whenText(m.before)}</td>
          <td>{whenText(m.after)}</td>
        </tr>
      ))}
    </tbody>
    {moved.length > SHOWN_ROWS && (
      <tfoot>
        <tr>
          <td colSpan={3}>and {moved.length - SHOWN_ROWS} more</td>
        </tr>
      </tfoot>
    )}
  </table>
);

/** The Time tool for some pictures. */
export const TimeTool = (props: { readonly pictures: readonly Picture[] }) => {
  const media = useMedia();
  const [changes, store] = useStore((s) => s.changes);
  const { tell } = useShell();
  const laid = useMemo(() => layOver(props.pictures, editsOf(changes)), [props.pictures, changes]);
  const waiting = useMemo(
    () => waitingOn(layOver(props.pictures, changes), ["taken", "zone"]),
    [props.pictures, changes],
  );
  const first = laid.find((p) => p.taken);
  /** Client gallery photos only the cloud has keep no zone. */
  const zoneless = laid.filter((p) => !keepsZone(p.picture)).length;
  const [mode, setMode] = useState<Mode>("shift");
  const [exact, setExact] = useState(first?.taken?.slice(0, 19) ?? "");
  const [shift, setShift] = useState("");
  const [zone, setZone] = useState("");
  /** The zone typed, as it would be used on the first picture's day. */
  const zoneTyped = zoneUsed(zone.trim(), laid.find((p) => p.taken)?.taken);
  const [keep, setKeep] = useState<Keep>("moment");
  const [zones, setZones] = useState<ReadonlyMap<string, string>>();
  const [looking, setLooking] = useState(false);
  const [phone, setPhone] = useState<string>();
  const pair = pairOf(laid, phone);

  /** Every picture of the album by the pair's camera, as it will be. */
  const sameCamera = useMemo(() => {
    if (!pair) return [];
    const camera = cameraOf(pair.camera.picture);
    const all = (media.data?.pictures ?? []).filter((p) => p.stack && cameraOf(p) === camera);
    return layOver(all, editsOf(changes));
  }, [pair, media.data, changes]);

  const op = ((): TimeOp | undefined => {
    if (mode === "exact") {
      const taken = parseLocal(exact);
      return taken ? { kind: "exact", taken } : undefined;
    }
    if (mode === "shift") {
      const ms = parseShift(shift);
      return ms ? { kind: "shift", ms } : undefined;
    }
    if (mode === "zone")
      return zone.trim() && zoneFor(zone.trim(), "2000-01-01 00:00:00")
        ? { kind: "zone", zone: zone.trim(), keep }
        : undefined;
    if (mode === "place") return zones ? { kind: "place", zones, keep } : undefined;
    const ms = pair ? pairShift(pair.camera, pair.phone) : undefined;
    return ms ? { kind: "pair", ms } : undefined;
  })();
  const moved = op ? moveTimes(op.kind === "pair" ? sameCamera : laid, op) : [];
  const placed = laid.filter((p) => p.taken && p.lat !== undefined && p.lon !== undefined);

  /** Asks the zone each placed picture's place kept on its day. */
  const lookUp = async (): Promise<void> => {
    setLooking(true);
    try {
      const got = await answer(
        api.places.zones.$post({
          json: {
            points: placed.map((p) => ({
              lat: p.lat as number,
              lon: p.lon as number,
              taken: (p.taken as string).slice(0, 19),
              ...(p.zone ? { zone: p.zone } : {}),
            })),
          },
        }),
      );
      setZones(
        new Map(
          placed.flatMap((p, i) => {
            // By name where known, so each picture's offset is read as Keep says.
            const z = got.names[i] ?? got.zones[i];
            return z ? [[p.picture.id, z] as const] : [];
          }),
        ),
      );
    } catch (error) {
      tell({ text: (error as Error).message, tone: "problem" });
    } finally {
      setLooking(false);
    }
  };

  const collect = (): void => {
    // The button only offers this with an operation that moves something.
    for (const c of timeChanges(moved, op as TimeOp))
      if (Object.keys(c.set).length) store.collectChange(c);
      else store.dropChange(c.id);
    const n = moved.length;
    tell({ text: `${n} ${n === 1 ? "time" : "times"} in Unsaved edits.` });
  };

  if (!laid.some((p) => p.taken))
    return (
      <p className="muted">
        {waiting
          ? "These times are suggestions. Accept them first."
          : "No capture times here. Try Suggest places and times, under Maintenance."}
      </p>
    );

  return (
    <div className="time-tool">
      {waiting > 0 && (
        <p className="muted">
          {waiting} selected {waiting === 1 ? "has a time" : "have times"} suggested, not accepted:
          this works from the time before {waiting === 1 ? "it" : "them"}.
        </p>
      )}
      <fieldset className="segmented">
        <legend className="vh">What to do</legend>
        {MODES.map(([id, words]) => {
          const off = (id === "zone" || id === "place") && zoneless === laid.length;
          return (
            <label key={id}>
              <input
                type="radio"
                name="time-mode"
                className="vh"
                checked={mode === id}
                disabled={off}
                onChange={() => setMode(id)}
              />
              {words}
            </label>
          );
        })}
      </fieldset>
      {zoneless > 0 && (
        <p className="muted">
          {zoneless === laid.length
            ? "A client gallery keeps no zone, only the clock reading."
            : `${zoneless} selected ${zoneless === 1 ? "is a client gallery photo" : "are client gallery photos"}, which keep no zone: a zone change leaves ${zoneless === 1 ? "it" : "them"} as ${zoneless === 1 ? "it is" : "they are"}.`}
        </p>
      )}
      {mode === "exact" && (
        <label className="time-field">
          Time
          <input
            aria-label="Time"
            value={exact}
            placeholder="2024-12-24 10:00:00"
            onChange={(e) => setExact(e.target.value)}
          />
          {props.pictures.length > 1 && (
            <small className="muted">
              The earliest picked moves to this time; the rest move with it.
            </small>
          )}
        </label>
      )}
      {mode === "shift" && (
        <label className="time-field">
          Shift by
          <input
            aria-label="Shift by"
            value={shift}
            placeholder="+1h02m, -30m, +45s"
            onChange={(e) => setShift(e.target.value)}
          />
        </label>
      )}
      {mode === "zone" && (
        <>
          <label className="time-field">
            Zone
            <input
              aria-label="Zone"
              value={zone}
              placeholder="-03:00 or America/Argentina/Ushuaia"
              onChange={(e) => setZone(e.target.value)}
            />
            {zoneTyped && <small className="muted">{zoneTyped}</small>}
          </label>
          <KeepChoice keep={keep} onKeep={setKeep} />
        </>
      )}
      {mode === "place" && (
        <>
          <KeepChoice keep={keep} onKeep={setKeep} />
          <button
            type="button"
            className="btn btn--sm"
            disabled={looking || !placed.length}
            onClick={() => void lookUp()}
          >
            {looking ? "Looking up…" : `Look up zones for ${placed.length} with a place`}
          </button>
        </>
      )}
      {mode === "pair" &&
        (pair ? (
          <fieldset className="time-pair">
            <legend>Which is the phone?</legend>
            {laid.map((p) => (
              <label key={p.picture.id}>
                <input
                  type="radio"
                  name="phone"
                  checked={pair.phone.picture.id === p.picture.id}
                  onChange={() => setPhone(p.picture.id)}
                />
                {nameOf(p.picture)} <small className="muted">{cameraOf(p.picture)}</small>
              </label>
            ))}
            <p className="muted">
              Every picture by {cameraOf(pair.camera.picture)} in this album moves{" "}
              {op ? shiftText((op as { ms: number }).ms) : "nothing"}.
            </p>
          </fieldset>
        ) : (
          <p className="muted">
            Pick two pictures of the same moment: one by the camera, one by the phone.
          </p>
        ))}
      {moved.length > 0 && <BeforeAfter moved={moved} />}
      <button
        type="button"
        className="btn btn--sm btn--primary"
        disabled={!moved.length}
        onClick={collect}
      >
        {moved.length ? `Add ${moved.length} to Unsaved edits` : "Add to Unsaved edits"}
      </button>
    </div>
  );
};

/** The Time tool for the pictures picked, in a drawer: for the selection bar and the panel. */
export const TimeDrawer = (props: { readonly onClose: () => void }) => {
  const picked = usePicked();
  return (
    <SidePanel
      label={picked.length ? `Time for ${namedPictures(picked)}` : "Time"}
      onClose={props.onClose}
    >
      <TimeTool pictures={picked} />
    </SidePanel>
  );
};
