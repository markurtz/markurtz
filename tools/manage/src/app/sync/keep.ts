// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Previews the server keeps until they run. Every write to files, every edit on the site and every
 * cloud job (a Sync, a new album, a delete, a link, the hosts' upkeep) is looked at first; the
 * preview stays here under an id and the page sends back only that id (and, to delete a whole
 * album, its address as typed), so what runs is what was shown. A preview runs once, on the host
 * it looked at (dev or production), whatever the switch says by then.
 *
 * One keeper serves the whole app, so every preview runs through one route.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { InputError, type Job } from "../../shared/job.ts";
import { Previews } from "../previews.ts";
import { type AppContext, checked } from "../server.ts";
import { itemOf } from "../../catalog/records.ts";

/** A preview the server keeps until it runs: its title, and the job that runs it. */
interface Kept {
  readonly title: string;
  /** The address a person must type to run it, for deleting a whole album. */
  readonly typed?: string;
  /**
   * The job, told to `begin` as it starts to change things, and which of the preview's changes
   * the person accepted, when they may choose among them.
   */
  readonly run: (job: Job, begin: () => void, accept?: readonly string[]) => Promise<unknown>;
  /** What it writes that only one job may write at a time, such as an album. */
  readonly claim?: string;
}

/** A preview as the page gets it: its id, title and host, and what the look found. */
export interface Looked<P> {
  readonly id: string;
  readonly title: string;
  readonly dev: boolean;
  readonly found: P;
}

/** Each app's keeper, so the routes that preview and the route that runs share one. */
const keepers = new WeakMap<AppContext, ReturnType<typeof makeKeeper>>();

/** A keeper of previews, for one app. */
const makeKeeper = (ctx: AppContext) => {
  const kept = new Previews<Kept>("p");
  /** Keeps a preview its caller looked at its own way. @returns Its id. */
  const keep = (preview: Kept): string => kept.keep(preview);
  /** What running jobs write, one job each: an album has one writer at a time. */
  const claimed = new Set<string>();

  /**
   * Previews a job as its dry run, and keeps the job that runs it.
   *
   * @param look The job, run with `dryRun`.
   * @param run The job for real, given what its preview found; it calls `begin` as it starts to
   *   change things, when a refusal can come after.
   * @param typed What a person must type to run it: a whole album's address, to delete it.
   * @param claim What it writes that one job at a time may: another running job of the same
   *   claim refuses it.
   */
  const preview = async <P>(
    signal: AbortSignal,
    title: string,
    look: (job: Job) => Promise<P>,
    run: (job: Job, found: P, begin: () => void) => Promise<unknown>,
    typed?: string,
    claim?: string,
  ): Promise<Looked<P>> => {
    let dev = false;
    const found = await ctx.jobs.run(
      `Previewing: ${title}`,
      (job) => {
        dev = job.dev === true;
        return look({ ...job, dryRun: true });
      },
      signal,
    );
    const id = keep({
      title,
      run: (job, begin) => run({ ...job, dev }, found, begin),
      ...(typed === undefined ? {} : { typed }),
      ...(claim === undefined ? {} : { claim }),
    });
    return { id, title, dev, found };
  };

  /**
   * Runs a job while it holds its claim: one writer at a time. Refused while another holds it,
   * before anything runs, so a kept preview stays kept and can run once the other ends.
   */
  const holding = async <R>(
    claim: string | undefined,
    title: string,
    run: () => Promise<R>,
  ): Promise<R> => {
    if (claim === undefined) return run();
    if (claimed.has(claim))
      throw new InputError(`${title} waits: another one is running for this album`);
    claimed.add(claim);
    try {
      return await run();
    } finally {
      claimed.delete(claim);
    }
  };

  /** The route that runs a kept preview, once. */
  const routes = new Hono().post(
    "/previews/:id/run",
    checked(
      "json",
      z.strictObject({ typed: z.string().optional(), accept: z.array(z.string()).optional() }),
    ),
    async (c) => {
      const { typed, accept } = c.req.valid("json");
      const id = c.req.param("id");
      const job = kept.peek(id);
      if (job.typed !== undefined && typed !== job.typed)
        throw new InputError(`type ${job.typed} to delete it`);
      // Run once: back only when it was refused before it did anything; a run that failed part
      // way is previewed again, never replayed.
      const done = await holding(job.claim, job.title, () =>
        kept.run(id, (_, begin) => ctx.jobs.run(job.title, (j) => job.run(j, begin, accept))),
      );
      return c.json({ title: job.title, done });
    },
  );
  return { keep, preview, routes };
};

/** The claim of whatever writes an album: its Sync, and an edit of what the cloud says of it. */
export const albumClaim = (album: string): string => {
  try {
    return `album ${itemOf(album).path}`;
  } catch {
    // A path that names no page: its job refuses it by itself.
    return `album ${album}`;
  }
};

/** The app's keeper of previews: made on first use, then the same one for every route. */
export const keeperOf = (ctx: AppContext): ReturnType<typeof makeKeeper> => {
  const had = keepers.get(ctx);
  if (had) return had;
  const made = makeKeeper(ctx);
  keepers.set(ctx, made);
  return made;
};
