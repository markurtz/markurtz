// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The kit of the drawings that play a small scene: most page tops, and the post cards.
 *
 * @module
 */
import {
  type Drawing,
  PI,
  S,
  type Subject,
  bump,
  drawing,
  f,
  lengthOf,
  lin,
  moves,
  ring,
  rot,
  scl,
  seg,
  sm,
} from "./art-draw";

/** Moved by x and y. */
const tr = (x: number, y = 0): string => `translate(${f(x)} ${f(y)})`;

/** The scenes' helpers. */
const KIT = { ...moves(), S, PI, f, lin, sm, seg, bump, ring, rot, scl, tr, lengthOf };

/**
 * A drawing that plays a scene.
 *
 * @param subject The drawing.
 */
export const scene = (subject: Subject<typeof KIT>): Drawing => drawing(subject, KIT);
