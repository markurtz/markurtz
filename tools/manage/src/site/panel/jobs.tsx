// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The long jobs running now, at the foot of the panel: each one's name, how far it has got and
 * what it is on, with Stop. A job shows once it has run a second, so a quick read doesn't flash
 * by. The tool tells the panel of each job's steps on one event stream; the screen that started a
 * job says how it ended.
 *
 * @module
 */

import { useEffect, useRef, useState } from "react";
import type { JobView } from "../../app/jobs.ts";
import { MANAGE_API, readJson } from "./api.ts";
import { hearNews } from "./news.ts";
import { addFoot } from "./registry.ts";
import { JOB_WORDS as W } from "./words.ts";

/** How long a job runs before it shows, in ms. */
export const SHOW_AFTER = 1000;

/** How long after a refused read of the jobs it is asked again, in ms, and how many times. */
export const READ_AGAIN_MS = 2000;
const READ_TRIES = 3;

/** The jobs to show at a time: those running for a while, oldest first. */
export const showing = (jobs: Iterable<JobView>, now: number): JobView[] =>
  [...jobs]
    .filter((j) => j.state === "running" && now - j.started >= SHOW_AFTER)
    .toSorted((a, b) => a.id - b.id);

/** The jobs as the tool tells them: read once, then kept up by its events. */
const useJobs = (): {
  jobs: JobView[];
  stop: (id: number) => void;
  refused?: { readonly id: number; readonly text: string };
} => {
  const [jobs, setJobs] = useState<ReadonlyMap<number, JobView>>(new Map());
  const [now, setNow] = useState(() => Date.now());
  // A Stop refused, by its job: it shows while that job does.
  const [refused, setRefused] = useState<{ id: number; text: string }>();
  useEffect(() => {
    // Jobs the stream told of while the list was being read: its news is newer than the list.
    let since: Set<number> | undefined;
    let reading: AbortController | undefined;
    let again: ReturnType<typeof setTimeout> | undefined;
    const put = (job: JobView): void => {
      since?.add(job.id);
      // A job already a second in shows at once, not at the clock's next tick.
      setNow(Date.now());
      setJobs((was) => {
        const next = new Map(was);
        if (job.state === "running") next.set(job.id, job);
        else next.delete(job.id);
        return next;
      });
    };
    /** Reads the whole list; one that is refused (too many asks at once) is asked again. */
    const readAll = async (tries: number): Promise<void> => {
      clearTimeout(again);
      reading?.abort();
      const mine = new AbortController();
      reading = mine;
      const told = new Set<number>();
      since = told;
      try {
        const all = await readJson<JobView[]>("/jobs", { signal: mine.signal }, MANAGE_API);
        if (mine.signal.aborted) return;
        since = undefined;
        setNow(Date.now());
        setJobs((was) => {
          const next = new Map(all.filter((j) => j.state === "running").map((j) => [j.id, j]));
          for (const id of told) {
            const newer = was.get(id);
            if (newer) next.set(id, newer);
            else next.delete(id);
          }
          return next;
        });
      } catch {
        if (mine.signal.aborted) return;
        since = undefined;
        if (tries > 1) again = setTimeout(() => void readAll(tries - 1), READ_AGAIN_MS);
      }
    };
    const stops = [
      hearNews("job", (said) => put((said as { job: JobView }).job)),
      // Read whole on each (re)connect: a step missed while away is in the list.
      hearNews("open", () => void readAll(READ_TRIES)),
    ];
    return () => {
      for (const stop of stops) stop();
      clearTimeout(again);
      reading?.abort();
    };
  }, []);
  // A job shows a second in, so the clock ticks while any runs.
  const running = jobs.size > 0;
  useEffect(() => {
    if (!running) return undefined;
    const tick = setInterval(() => setNow(Date.now()), SHOW_AFTER / 2);
    return () => clearInterval(tick);
  }, [running]);
  // A Stop asked and not yet answered, by its job: a second press asks nothing more.
  const stopping = useRef(new Set<number>());
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const stop = (id: number): void => {
    if (stopping.current.has(id)) return;
    stopping.current.add(id);
    setRefused(undefined);
    readJson<unknown>(`/jobs/${id}/stop`, { method: "POST" }, MANAGE_API)
      .catch((e: unknown) => {
        if (here.current) setRefused({ id, text: (e as Error).message });
      })
      .finally(() => stopping.current.delete(id));
  };
  return { jobs: showing(jobs.values(), now), stop, ...(refused ? { refused } : {}) };
};

/** How far a job has got, in words. */
export const howFar = (job: JobView): string =>
  [job.total > 0 ? W.of(job.done, job.total) : W.working, job.label].filter(Boolean).join(" · ");

/** The foot's running jobs. */
export const JobsPart = () => {
  const { jobs, stop, refused } = useJobs();
  if (!jobs.length) return null;
  return (
    <section className="jobs" aria-label={W.running}>
      <ul className="jobs-list">
        {jobs.map((job) => (
          <li key={job.id} className="job">
            <span className="job-name">{job.title}</span>
            {job.total > 0 ? (
              <progress
                className="job-bar"
                max={job.total}
                value={job.done}
                aria-label={W.progressOf(job.title)}
              />
            ) : null}
            <span className="job-far">{howFar(job)}</span>
            <button
              type="button"
              className="action"
              aria-label={W.stopOf(job.title)}
              onClick={() => stop(job.id)}
            >
              {W.stop}
            </button>
            {refused?.id === job.id ? (
              <p className="job-refused" role="alert">
                {refused.text}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
};

/** Puts the running jobs first in the foot. */
export const addJobs = (): void => addFoot({ id: "jobs", order: 0, Part: JobsPart });
