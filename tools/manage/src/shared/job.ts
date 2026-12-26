// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What every job of the Site manager shares: whether it only looks, who ran it, how it reports
 * progress and how it is stopped. A job that changes something is first run with `dryRun`, which
 * returns what it would do and changes nothing; the same job run again without it makes the change.
 *
 * @module
 */

import type { Client } from "./client.ts";

/** How one job runs. */
export interface Job {
  /** Only work out what would change, and change nothing. */
  readonly dryRun?: boolean;
  /** Use the dev bucket and client Worker instead of production's. */
  readonly dev?: boolean;
  /** What ran it, for a record's history, such as `Site manager: sync`. */
  readonly by?: string;
  /** Called after each step of a long job, naming what it worked on. */
  readonly progress?: (done: number, total: number, label: string) => void;
  /** Stops a long job between steps. */
  readonly signal?: AbortSignal;
  /**
   * What the person confirmed, as the job's preview (its `dryRun`) listed it: the files, keys or
   * changes it named. A job that deletes refuses to run without it, and any job given it refuses
   * when what it would do now differs, so it does only what was previewed.
   */
  readonly confirm?: readonly string[];
  /**
   * Told as the job starts to change things, once its own checks pass: a refusal after this
   * can't be met by running its preview again, which would do part of it twice.
   */
  readonly begin?: () => void;
  /**
   * Where a client gallery goes instead of the one the environment names: the preview's own
   * folder, for a gallery shown on the dev site before its first Send. Its galleries make no
   * "Download all" zips.
   */
  readonly client?: Client;
}

/** What a job is recorded as when it doesn't say. */
export const BY = "Site manager";

/** A job's name for a record's history. */
export const byOf = (job: Job, what: string): string => job.by ?? `${BY}: ${what}`;

/** A job asked for something that can't be done as asked: the person changes the request. */
export class InputError extends Error {}

/**
 * Checks a job against what its preview showed: a dry run, or a run given no `confirm` when it
 * needn't have one, goes ahead.
 *
 * @param now What the job would do now, as its preview lists it.
 * @param required Whether it must be confirmed (it deletes).
 * @throws InputError when it must be confirmed and wasn't, or what it would do has changed.
 */
export const confirmed = (job: Job, now: readonly string[], required = false): void => {
  if (job.dryRun === true) return;
  if (!job.confirm) {
    if (required)
      throw new InputError("confirm what this deletes: preview it first and pass back its list");
    return;
  }
  const a = [...job.confirm].toSorted();
  const b = [...now].toSorted();
  if (a.length !== b.length || a.some((x, i) => x !== b[i]))
    throw new InputError("it changed since the preview, so nothing was done: look again");
};

/** Throws the job's stop reason if it was stopped. */
export const checkStop = (job: Job): void => job.signal?.throwIfAborted();

/** Counts steps for a job's progress, stopping between them when asked. */
export const stepper = (job: Job, total: number): ((label: string) => void) => {
  let done = 0;
  return (label) => {
    done += 1;
    job.progress?.(done, total, label);
    checkStop(job);
  };
};

/**
 * A part of a job, filling `size` of the job's `total` units from `from`: the part reports its own
 * done and total, and the job hears where the whole stands. A part that reports no total is done.
 */
export const partOf = (job: Job, from: number, size: number, total: number): Job => ({
  ...job,
  progress: (done, of, label) =>
    job.progress?.(Math.round(from + (of ? (size * Math.min(done, of)) / of : size)), total, label),
});

/**
 * Refuses a job on public pictures, their host or the site's records while Dev is on: they have
 * one host, so nothing there would go to dev as the Dev switch says.
 *
 * @param what What would be done, such as `syncing ant`.
 * @throws InputError with Dev on.
 */
export const noDevHost = (job: Job, what: string): void => {
  if (job.dev === true)
    throw new InputError(
      `Dev is on, and ${what} has no dev host: public pictures and the site's records have one. Switch Dev off to do it.`,
    );
};
