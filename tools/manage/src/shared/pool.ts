// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Running jobs a few at a time, such as uploads: each worker takes the next job when it is free.
 *
 * @module
 */

/**
 * Runs work on every item, at most `size` at once, and waits for all of them.
 *
 * @throws The first error a job throws, once the jobs already running have ended.
 */
export const pool = async <T>(
  items: readonly T[],
  size: number,
  work: (item: T) => Promise<void>,
): Promise<void> => {
  let next = 0;
  let failed: { error: unknown } | undefined;
  const worker = async (): Promise<void> => {
    while (next < items.length && !failed) {
      const item = items[next++] as T;
      try {
        // oxlint-disable-next-line no-await-in-loop -- each worker takes the next job when free
        await work(item);
      } catch (error) {
        failed ??= { error };
      }
    }
  };
  // A size that isn't a count (none, or NaN) still runs the jobs, one at a time.
  const width = Number.isFinite(size) ? Math.max(1, Math.floor(size)) : 1;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  if (failed) throw failed.error;
};
