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

/** The requests waiting on an album's read, through every read that took another's place. */
interface Chain {
  /** How many requests wait. */
  waiting: number;
  /** Set once the answer is given: a request that leaves after it stops nothing. */
  settled: boolean;
  /** Stops the read under way now. */
  stop: AbortController;
}

/** A read under way, and who waits on it. */
interface Running<T> {
  /** What it read from, each compared by identity. */
  readonly inputs: readonly unknown[];
  readonly stop: AbortController;
  /** Its answer, or the answer of the read that took its place. */
  readonly answer: Promise<T>;
  /** Hands its waiters the answer of the read that took its place. */
  readonly pass: (next: Promise<T>) => void;
  /** Who waits on it, and on the reads before it that it took the place of. */
  readonly chain: Chain;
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
    // A request that has already gone joins nothing and starts nothing.
    if (signal?.aborted) return Promise.reject(signal.reason as Error);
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
      // The requests waiting on the read this one replaces wait on this one now.
      const chain = was?.chain ?? { waiting: 0, settled: false, stop };
      chain.stop = stop;
      now = { inputs, stop, answer, pass, chain };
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
    const { chain } = now;
    chain.waiting += 1;
    // A request that leaves takes its place in the count with it, once, and only while the
    // read it waits for is still under way: a request that ends later stops no newer read.
    const leave = (): void => {
      if (chain.settled) return;
      chain.waiting -= 1;
      if (chain.waiting <= 0) chain.stop.abort(signal?.reason);
    };
    const finish = (): void => {
      chain.settled = true;
      signal?.removeEventListener("abort", leave);
    };
    signal?.addEventListener("abort", leave, { once: true });
    now.answer.then(finish, finish);
    return now.answer;
  };
};
