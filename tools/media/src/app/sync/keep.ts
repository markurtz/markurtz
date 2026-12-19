// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Previews the server keeps until they run. Every cloud job (a Sync, a new album, a delete, a
 * link, the hosts' upkeep) is looked at first, as its own dry run; the preview stays here under
 * an id and the page sends back only that id (and, to delete a whole album, its address as
 * typed), so what runs is what was shown. A preview runs once, on the host it looked at (dev or
 * production), whatever the switch says by then.
 *
 * One keeper serves the whole app, so every cloud job's preview runs through one route.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { InputError, type Job } from "../../shared/job.ts";
import { KEEP_PREVIEWS } from "../edits.ts";
import { type AppContext, checked } from "../server.ts";

/** A preview the server keeps until it runs: its title, and the job that runs it. */
interface Kept {
  readonly title: string;
  /** Whether it looked at the dev host: it runs there too. */
  readonly dev: boolean;
  /** The address a person must type to run it, for deleting a whole album. */
  readonly typed?: string;
  readonly run: (job: Job) => Promise<unknown>;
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
  const kept = new Map<string, Kept>();
  let next = 0;
  const keep = (preview: Kept): string => {
    next += 1;
    const id = `c${next}`;
    kept.set(id, preview);
    for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP_PREVIEWS)))
      kept.delete(old);
    return id;
  };

  /**
   * Previews a job as its dry run, and keeps the job that runs it.
   *
   * @param look The job, run with `dryRun`.
   * @param run The job for real, given what its preview found.
   * @param typed What a person must type to run it: a whole album's address, to delete it.
   */
  const preview = async <P>(
    signal: AbortSignal,
    title: string,
    look: (job: Job) => Promise<P>,
    run: (job: Job, found: P) => Promise<unknown>,
    typed?: string,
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
      dev,
      run: (job) => run({ ...job, dev }, found),
      ...(typed === undefined ? {} : { typed }),
    });
    return { id, title, dev, found };
  };

  /** The route that runs a kept preview, once. */
  const routes = new Hono().post(
    "/cloud/:id/run",
    checked("json", z.strictObject({ typed: z.string().optional() })),
    async (c) => {
      const id = c.req.param("id");
      const job = kept.get(id);
      if (!job) throw new InputError("that preview is gone: preview it again");
      if (job.typed !== undefined && c.req.valid("json").typed !== job.typed)
        throw new InputError(`type ${job.typed} to delete it`);
      // Taken out first, so a second click can't run it twice. Back only when it was refused
      // before it did anything; a run that failed part way is previewed again, never replayed.
      kept.delete(id);
      try {
        return c.json({ title: job.title, done: await ctx.jobs.run(job.title, job.run) });
      } catch (error) {
        if (error instanceof InputError) kept.set(id, job);
        throw error;
      }
    },
  );
  return { preview, routes };
};

/** The app's keeper of previews: made on first use, then the same one for every route. */
export const keeperOf = (ctx: AppContext): ReturnType<typeof makeKeeper> => {
  const had = keepers.get(ctx);
  if (had) return had;
  const made = makeKeeper(ctx);
  keepers.set(ctx, made);
  return made;
};
