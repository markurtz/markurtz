// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The editors a cell opens for its own picture: the bulk bar's place picker over one picture, and
 * the picture's own time fields. They read the workspace's pictures and guesses from it, so the rows
 * that open them never draw again for a change that isn't theirs.
 *
 * @module
 */

import { createContext, type ReactNode, useContext, useState } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { SetPlace, ShiftTime, spotsOf } from "../places/actions.tsx";
import type { Guesses } from "../places/guesses.ts";
import { TimeFields } from "../places/TimeFields.tsx";
import type { Held } from "./model.ts";
import type { Spot } from "../places/model.ts";

/** The editors a row opens from its cells, for one picture. */
export interface Editors {
  readonly place: (id: string, close: () => void) => ReactNode;
  readonly time: (id: string, close: () => void) => ReactNode;
}

/** What the editors read from the workspace. */
export interface EditorsFrom {
  readonly picture: (id: string) => Picture | undefined;
  readonly onHold: (edits: readonly Held[], words: string) => void;
  readonly guesses: ReadonlyMap<string, Guesses>;
  /** The album's pictures, for the places it uses and the pins around the one being placed. */
  readonly around: readonly Spot[];
}

/* v8 ignore start -- a stand-in: the workspace always gives its own */
const From = createContext<EditorsFrom>({
  picture: () => undefined,
  onHold: () => undefined,
  guesses: new Map(),
  around: [],
});
/* v8 ignore stop */

/** Gives the editors the workspace's pictures. */
export const EditorsProvider = From.Provider;

const spotsFor = (from: EditorsFrom, id: string) => {
  const p = from.picture(id);
  return spotsOf(p ? [p] : []);
};

const PlaceFor = ({ id, close }: { readonly id: string; readonly close: () => void }) => {
  const from = useContext(From);
  return (
    <SetPlace
      spots={spotsFor(from, id)}
      onHold={from.onHold}
      onDone={close}
      guesses={from.guesses}
      around={from.around}
    />
  );
};

/**
 * One picture's time: the fields to type it in, which is the only way to give a picture with no
 * time one, and Shift time from them, for a shift typed as one or a zone that keeps the moment.
 */
const TimeFor = ({ id, close }: { readonly id: string; readonly close: () => void }) => {
  const from = useContext(From);
  const [shift, setShift] = useState(false);
  const spots = spotsFor(from, id);
  const [spot] = spots;
  if (!spot) return null;
  return shift ? (
    <ShiftTime spots={spots} onHold={from.onHold} onDone={close} />
  ) : (
    <TimeFields spot={spot} onHold={from.onHold} onDone={close} onShift={() => setShift(true)} />
  );
};

/** The editors, the same for every row. */
export const EDITORS: Editors = {
  place: (id, close) => <PlaceFor id={id} close={close} />,
  time: (id, close) => <TimeFor id={id} close={close} />,
};
