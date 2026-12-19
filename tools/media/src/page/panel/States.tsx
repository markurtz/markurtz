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
  KIND_WORDS,
  LOCATION_WORDS,
  LOCATIONS,
  locationOf,
  kindOf,
  SELECTION_WORDS,
  SELECTIONS,
  selectionOf,
  SYNC_WORDS,
  SYNCS,
  syncOf,
} from "../filters/states.ts";
import { useTip } from "../shared/Tip.tsx";

/** What the next Sync does with a picture in words: Up to date, or the change, as "Blocked: New". */
export const syncText = (p: Picture, album: AlbumId | undefined): string => {
  const sync = syncOf(p, album);
  const kind = kindOf(p, album);
  return sync === "current" || !kind
    ? SYNC_WORDS[sync].name
    : `${SYNC_WORDS[sync].name}: ${KIND_WORDS[kind].name}`;
};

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

/** One picture's three values: where it is, whether the album takes it, what Sync does. */
export const StateLine = (props: {
  readonly picture: Picture;
  readonly album: AlbumId | undefined;
}) => {
  const { picture: p, album } = props;
  const location = LOCATION_WORDS[locationOf(p)];
  const selection = SELECTION_WORDS[selectionOf(p, album)];
  const sync = syncOf(p, album);
  return (
    <p className="state-line" aria-label="Picture state">
      <Value name={location.name} help={location.help} />
      <Value name={selection.name} help={selection.help} />
      <Value
        name={syncText(p, album)}
        help={SYNC_WORDS[sync].help}
        {...(sync === "current" ? {} : { tone: sync })}
      />
    </p>
  );
};

/** How many of the pictures have each value of a group, the most first; none left out. */
const countsOf = <T extends string>(
  pictures: readonly Picture[],
  order: readonly { readonly value: T; readonly name: string }[],
  of: (p: Picture) => T,
): string => {
  const by = new Map<T, number>();
  for (const p of pictures) by.set(of(p), (by.get(of(p)) ?? 0) + 1);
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
  if (!pictures.length) return null;
  const syncs = SYNCS.map((s) => ({ value: s.value, name: s.name }));
  return (
    <dl className="state-counts" aria-label="Picture states">
      <div>
        <dt>Location</dt>
        <dd>{countsOf(pictures, LOCATIONS, locationOf)}</dd>
      </div>
      <div>
        <dt>Selection</dt>
        <dd>{countsOf(pictures, SELECTIONS, (p) => selectionOf(p, album))}</dd>
      </div>
      <div>
        <dt>Sync</dt>
        <dd>{countsOf(pictures, syncs, (p) => syncOf(p, album))}</dd>
      </div>
    </dl>
  );
};
