// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One read of an album's media at a time, however many parts of the page ask for it: the
 * Pictures screen, the section cards and the section checks each ask on their own, and an album
 * of thousands of files read three times over is three times the wait and three bars in the
 * tray.
 *
 * A request while a read of the same album runs joins it when nothing it reads from has changed
 * since it started. When something has (a write, a file in its folders), the read starts again
 * and everyone waiting gets the new one's answer: the old one would be out of date. The read
 * stops only when every request waiting on it has gone, or when it is stopped in the tray.
 *
 * @module
 */

/** A read under way, and who waits on it. */
interface Running<T> {
  /** What it read from, each compared by identity. */
  readonly inputs: readonly unknown[];
  readonly stop: AbortController;
  /** Its answer, or the answer of the read that took its place. */
  readonly answer: Promise<T>;
  /** Hands its waiters the answer of the read that took its place. */
  readonly pass: (next: Promise<T>) => void;
  /** How many requests wait on it, and on the reads before it that it took the place of. */
  waiting: number;
}

/** Starts a read; it stops when `signal` aborts. */
export type StartRead<T> = (signal: AbortSignal) => Promise<T>;

/**
 * A place for each album's read.
 *
 * @returns A function that answers a request for an album: from the read under way when its
 *   `inputs` are the same, else from a new read started with `start`.
 */
export const sharedReads = <T>() => {
  const running = new Map<string, Running<T>>();
  return (
    album: string,
    inputs: readonly unknown[],
    start: StartRead<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    const was = running.get(album);
    const same =
      was !== undefined &&
      was.inputs.length === inputs.length &&
      was.inputs.every((v, i) => Object.is(v, inputs[i]));
    let now = was as Running<T>;
    if (!same) {
      const stop = new AbortController();
      const { promise: answer, resolve, reject } = Promise.withResolvers<T>();
      let passed = false;
      const pass = (next: Promise<T>): void => {
        passed = true;
        next.then(resolve, reject);
      };
      const read = start(stop.signal);
      // Once another read has taken its place, how this one ends (stopped, most likely) is no
      // one's answer.
      read.then(
        (got) => passed || resolve(got),
        (error: unknown) => passed || reject(error),
      );
      now = { inputs, stop, answer, pass, waiting: was?.waiting ?? 0 };
      running.set(album, now);
      const mine = now;
      const forget = (): void => {
        if (running.get(album) === mine) running.delete(album);
      };
      read.then(forget, forget);
      if (was) {
        was.pass(answer);
        was.stop.abort(new Error("read again"));
      }
    }
    now.waiting += 1;
    const current = (): Running<T> => running.get(album) ?? now;
    signal?.addEventListener(
      "abort",
      () => {
        const at = current();
        at.waiting -= 1;
        if (at.waiting <= 0) at.stop.abort(signal.reason);
      },
      { once: true },
    );
    return now.answer;
  };
};
