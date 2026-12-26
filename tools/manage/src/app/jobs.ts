// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's jobs and the news it sends the page: each job's progress, its end, and the folders
 * that changed on disk. The page hears it all on one event stream; any job can be stopped.
 *
 * @module
 */

import { type Job, InputError } from "../shared/job.ts";

/** A job as the tray shows it. */
export interface JobView {
  readonly id: number;
  readonly title: string;
  readonly state: "running" | "done" | "failed" | "stopped";
  readonly done: number;
  readonly total: number;
  /** What it last worked on, or why it failed. */
  readonly label: string;
  /** When it started, in ms. */
  readonly started: number;
  /** When it ended, in ms; none while it runs. */
  readonly ended?: number;
}

/** News for the page. */
export type News =
  | { readonly type: "job"; readonly job: JobView }
  | { readonly type: "changed"; readonly folder: string }
  /** A library folder went away (or came back): the page reads the library again. */
  | { readonly type: "library" };

/** Hears news. */
export type Listener = (news: News) => void;

/** How many finished jobs the tray keeps. */
export const KEEP_FINISHED = 20;

/** Every job of a launch, and who listens. */
export class Jobs {
  private next = 0;
  private readonly views = new Map<number, JobView>();
  private readonly stops = new Map<number, AbortController>();
  private readonly listeners = new Set<Listener>();

  private readonly base: () => Job;
  private readonly now: () => number;

  /**
   * @param base What every job starts from, asked as each starts: the dev switch can change.
   * @param now The clock jobs are timed by.
   */
  constructor(base: () => Job = () => ({}), now: () => number = Date.now) {
    this.base = base;
    this.now = now;
  }

  /** Starts hearing news; the returned function stops. */
  listen(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Sends news to everyone listening. */
  tell(news: News): void {
    // Each on its own: one listener that throws (a page that has gone) never keeps the news
    // from the rest.
    for (const l of this.listeners)
      try {
        l(news);
      } catch (error) {
        console.warn(`a listener could not take the news: ${(error as Error).message}`);
      }
  }

  /** The tray: running jobs, then the newest finished. */
  list(): JobView[] {
    return [...this.views.values()].toReversed();
  }

  private set(view: JobView): void {
    this.views.set(view.id, view);
    const finished = [...this.views.values()].filter((v) => v.state !== "running");
    for (const old of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED)))
      this.views.delete(old.id);
    this.tell({ type: "job", job: view });
  }

  /**
   * Runs work as a job the tray shows, stopped when asked or when `signal` aborts.
   *
   * @returns What the work returned.
   */
  async run<T>(title: string, work: (job: Job) => Promise<T>, signal?: AbortSignal): Promise<T> {
    this.next += 1;
    const id = this.next;
    const stop = new AbortController();
    // A request that has already gone stops the job at its first step; a listener added to a
    // signal that has fired would never hear it.
    const gone = (): void => stop.abort(signal?.reason);
    if (signal?.aborted) gone();
    else signal?.addEventListener("abort", gone, { once: true });
    this.stops.set(id, stop);
    let view: JobView = {
      id,
      title,
      state: "running",
      done: 0,
      total: 0,
      label: "",
      started: this.now(),
    };
    this.set(view);
    try {
      const result = await work({
        ...this.base(),
        signal: stop.signal,
        progress: (done, total, label) => {
          view = { ...view, done, total, label };
          this.set(view);
        },
      });
      this.set({ ...view, state: "done", label: "", ended: this.now() });
      return result;
    } catch (error) {
      this.set({
        ...view,
        state: stop.signal.aborted ? "stopped" : "failed",
        label: (error as Error).message,
        ended: this.now(),
      });
      throw error;
    } finally {
      signal?.removeEventListener("abort", gone);
      this.stops.delete(id);
    }
  }

  /**
   * Stops a running job between its steps.
   *
   * @throws InputError for a job that isn't running.
   */
  stop(id: number): void {
    const stop = this.stops.get(id);
    if (!stop) throw new InputError(`job ${id} isn't running`);
    stop.abort(new Error("stopped"));
  }
}
