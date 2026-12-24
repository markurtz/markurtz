// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The editors a cell opens for its own picture: the same place picker and time fields as the bulk
 * bar's, over one picture. They read the workspace's pictures and guesses from it, so the rows
 * that open them never draw again for a change that isn't theirs.
 *
 * @module
 */

import { createContext, type ReactNode, useContext } from "react";
import type { Picture } from "../../../app/albums/types.ts";
import { SetPlace, ShiftTime, spotsOf } from "../places/actions.tsx";
import type { Guesses } from "../places/guesses.ts";
import type { Held } from "./model.ts";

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
}

/* v8 ignore start -- a stand-in: the workspace always gives its own */
const From = createContext<EditorsFrom>({
  picture: () => undefined,
  onHold: () => undefined,
  guesses: new Map(),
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
    />
  );
};

const TimeFor = ({ id, close }: { readonly id: string; readonly close: () => void }) => {
  const from = useContext(From);
  return <ShiftTime spots={spotsFor(from, id)} onHold={from.onHold} onDone={close} />;
};

/** The editors, the same for every row. */
export const EDITORS: Editors = {
  place: (id, close) => <PlaceFor id={id} close={close} />,
  time: (id, close) => <TimeFor id={id} close={close} />,
};
