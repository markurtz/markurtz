// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The kit of the coming-soon drawings: an album's prints, a film's player and a project's plan.
 *
 * @module
 */
import {
  type Drawing,
  type Motion,
  PI,
  S,
  type Stage,
  type Subject,
  bump,
  drawing,
  f,
  moves,
  scl,
  seg,
} from "./art-draw";

const { T, V, D, W, rest } = moves({ least: 0 });

/** Writes parts in one after another between a and b, each taking the same time. */
const writeIn = (st: Stage, q: number, is: readonly number[], a: number, b: number): void => {
  const w = (b - a) / is.length;
  for (const [n, i] of is.entries()) {
    const g = seg(q, a + n * w, a + (n + 1) * w);
    D(st, i, g);
    V(st, [i], g > 0);
  }
};

/** Prints: the two loose ones (parts 0 and 1) swing into the stack. */
const fan = (st: Stage, q: number): void => {
  const g = seg(q, 0.08, 0.5) + 0.12 * bump(q, 0.42, 0.62);
  T(st, [0], `rotate(${f(9 * (1 - g))} 1367.5 324.4)`);
  T(st, [1], `rotate(${f(-7 * (1 - g))} 1412.5 313)`);
};

/** Prints: the photo rises into the top one. */
const rise = (st: Stage, q: number, photo: number): void => {
  const u = seg(q, 0.5, 0.85);
  T(st, [photo], `translate(0 ${f(70 * (1 - u))})`);
  V(st, [photo], u > 0.02, u);
};

/**
 * A film's player: the play button pops, and the playhead runs along the bar and springs back.
 *
 * @param button The play button's part.
 * @param head The playhead's part.
 * @param run How far the playhead runs.
 * @param captions The caption lines, which write themselves in.
 */
const player =
  (button: number, head: number, run: number, captions: readonly number[] = []): Motion =>
  (st, ph, q) => {
    if (ph !== "fn") {
      rest(st, ph, captions);
      return;
    }
    writeIn(st, q, captions, 0.3, 0.62);
    const [cx, cy] = W(st, button).c;
    T(st, [button], scl(cx, cy, 1 + 0.14 * bump(q, 0.02, 0.2)));
    T(st, [head], `translate(${f(run * seg(q, 0.12, 0.74) - run * seg(q, 0.8, 0.95))} 0)`);
  };

/**
 * A project's plan: the square slides into place and the plan's lines draw in.
 *
 * @param square The square's part.
 * @param lines The plan's lines, in the order they are drawn.
 */
const plan =
  (square: number, lines: readonly number[]): Motion =>
  (st, ph, q) => {
    if (ph !== "fn") {
      rest(st, ph, lines);
      return;
    }
    writeIn(st, q, lines, 0.14, 0.86);
    const x = 60 * (1 - seg(q, 0, 0.14)) - 20 * bump(q, 0.5, 0.8);
    T(st, [square], `translate(${f(x)} 0)`);
  };

/** The works' helpers. */
const KIT = { S, PI, f, T, rest, fan, rise, player, plan };

/**
 * A drawing for work that is coming soon.
 *
 * @param subject The drawing.
 */
export const work = (subject: Subject<typeof KIT>): Drawing => drawing(subject, KIT);
