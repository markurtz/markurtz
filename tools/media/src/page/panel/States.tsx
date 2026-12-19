// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Pictures' states in the right column, written out: one picture's Location, Selection and Sync
 * in one line, or how many pictures have each value of each, a line a group.
 *
 * @module
 */

import type { AlbumId, Picture } from "../api.ts";
import {
  type Kind,
  KIND_WORDS,
  LOCATION_WORDS,
  LOCATIONS,
  locationOf,
  kindOf,
  SELECTION_WORDS,
  SELECTIONS,
  selectionHelpOf,
  selectionOf,
  type Sync,
  SYNC_WORDS,
  SYNCS,
  syncOf,
} from "../filters/states.ts";
import { useTip } from "../shared/Tip.tsx";
import { useChecked } from "../store/media.ts";

/** What the next Sync does with a picture in words: Up to date, or the change, as "Blocked: New". */
export const syncText = (sync: Sync, kind: Kind | undefined): string =>
  sync === "current" || !kind
    ? SYNC_WORDS[sync].name
    : `${SYNC_WORDS[sync].name}: ${KIND_WORDS[kind].name}`;

/** One value, with what it means on hover. */
const Value = (props: { readonly name: string; readonly help: string; readonly tone?: string }) => {
  const { props: tip, tip: shown } = useTip<HTMLSpanElement>(props.help);
  return (
    <>
      <span className={props.tone ? `badge ${props.tone}` : "state-value"} {...tip}>
        {props.name}
      </span>
      {shown}
    </>
  );
};

/**
 * One picture's three values: where it is, whether the album takes it, what Sync does; with why
 * it is out when it is. Where it is alone while the album couldn't be checked, or for a file the
 * check gave no answer for.
 */
export const StateLine = (props: {
  readonly picture: Picture;
  readonly album: AlbumId | undefined;
}) => {
  const { picture: p, album } = props;
  const checked = useChecked();
  const location = LOCATION_WORDS[locationOf(p)];
  const selection = selectionOf(p, album, checked);
  const sync = syncOf(p, album, checked);
  const why = selectionHelpOf(p, album, checked);
  const out = selection === "skipped" || selection === "excluded";
  return (
    <>
      <p className="state-line" aria-label="Picture state">
        <Value name={location.name} help={location.help} />
        {selection && <Value name={SELECTION_WORDS[selection].name} help={why ?? ""} />}
        {/* Nothing to do for a picture the album leaves out goes without saying. */}
        {sync && !(out && sync === "current") && (
          <Value
            name={syncText(sync, kindOf(p, album))}
            help={SYNC_WORDS[sync].help}
            {...(sync === "current" ? {} : { tone: sync })}
          />
        )}
      </p>
      {out && <p className="state-why muted">{why}</p>}
    </>
  );
};

/** How many of the pictures have each value of a group, the most first; none left out. */
const countsOf = <T extends string>(
  pictures: readonly Picture[],
  order: readonly { readonly value: T; readonly name: string }[],
  of: (p: Picture) => T | undefined,
): string => {
  const by = new Map<T, number>();
  for (const p of pictures) {
    const value = of(p);
    if (value) by.set(value, (by.get(value) ?? 0) + 1);
  }
  return order
    .filter((w) => by.has(w.value))
    .map((w) => `${by.get(w.value)} ${w.name}`)
    .join(", ");
};

/** Many pictures' states: a line for each group, with how many have each value. */
export const StateCounts = (props: {
  readonly pictures: readonly Picture[];
  readonly album: AlbumId | undefined;
}) => {
  const { pictures, album } = props;
  const checked = useChecked();
  if (!pictures.length) return null;
  const syncs = SYNCS.map((s) => ({ value: s.value, name: s.name }));
  const selections = countsOf(pictures, SELECTIONS, (p) => selectionOf(p, album, checked));
  const sync = countsOf(pictures, syncs, (p) => syncOf(p, album, checked));
  return (
    <dl className="state-counts" aria-label="Picture states">
      <div>
        <dt>Location</dt>
        <dd>{countsOf(pictures, LOCATIONS, locationOf)}</dd>
      </div>
      {selections && (
        <div>
          <dt>Selection</dt>
          <dd>{selections}</dd>
        </div>
      )}
      {sync && (
        <div>
          <dt>Sync</dt>
          <dd>{sync}</dd>
        </div>
      )}
    </dl>
  );
};
