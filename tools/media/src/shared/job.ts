// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What every job of the media app shares: whether it only looks, who ran it, how it reports
 * progress and how it is stopped. A job that changes something is first run with `dryRun`, which
 * returns what it would do and changes nothing; the same job run again without it makes the change.
 *
 * @module
 */

/** How one job runs. */
export interface Job {
  /** Only work out what would change, and change nothing. */
  readonly dryRun?: boolean;
  /** Use the dev bucket and client Worker instead of production's. */
  readonly dev?: boolean;
  /** What ran it, for a record's history, such as `media app: sync`. */
  readonly by?: string;
  /** Called after each step of a long job, naming what it worked on. */
  readonly progress?: (done: number, total: number, label: string) => void;
  /** Stops a long job between steps. */
  readonly signal?: AbortSignal;
}

/** What a job is recorded as when it doesn't say. */
export const BY = "media app";

/** A job's name for a record's history. */
export const byOf = (job: Job, what: string): string => job.by ?? `${BY}: ${what}`;

/** A job asked for something that can't be done as asked: the person changes the request. */
export class InputError extends Error {}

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
