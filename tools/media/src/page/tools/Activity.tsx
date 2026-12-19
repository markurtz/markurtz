// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Activity in the top bar: while anything runs, a turning ring and the first job with how far
 * ("Reading files 62%"); otherwise just Activity. It opens a list: a card for each running job
 * (its name, what it is on, a bar with "1,204 of 1,940", and Stop), then one line for each job
 * finished lately (a mark, the result, how long ago), a failed one opening to say why.
 *
 * @module
 */

import { useEffect, useState } from "react";
import { answer, api, type JobView } from "../api.ts";
import { Popover, usePopover } from "../shared/Popover.tsx";
import { Progress } from "../shared/Progress.tsx";
import { Truncate } from "../shared/Tip.tsx";
import { useShell } from "../shell/context.ts";

/**
 * What Activity's button says: the first job running and how far, and how many run when more
 * than one does; otherwise Activity.
 */
export const activityText = (jobs: readonly JobView[]): string => {
  const running = jobs.filter((j) => j.state === "running");
  const job = running[0];
  if (!job) return "Activity";
  const first = job.total ? `${job.title} ${Math.floor((job.done / job.total) * 100)}%` : job.title;
  return running.length > 1 ? `${first} · ${running.length} running` : first;
};

/** How long ago a time was, in the fewest words: "Just now", "4 min ago", "2 hr ago", "3 days ago". */
export const agoText = (at: number, now: number): string => {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
};

/** The time now, moving on each minute while shown. */
const useNow = (): number => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

/** A running job's card: its name and Stop, what it is on, and a bar with how far. */
const Running = ({ job }: { readonly job: JobView }) => {
  const { tell } = useShell();
  const stop = (): void =>
    void answer(api.jobs[":id"].stop.$post({ param: { id: String(job.id) } })).catch(
      (error: unknown) =>
        tell({ text: `${job.title} didn't stop: ${(error as Error).message}`, tone: "problem" }),
    );
  return (
    <li className="job-card">
      <div className="job-head">
        <Truncate className="job-title" text={job.title} />
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-label={`Stop ${job.title}`}
          onClick={stop}
        >
          Stop
        </button>
      </div>
      {job.label && <Truncate className="job-on muted" text={job.label} />}
      <Progress label={job.title} {...(job.total ? { done: job.done, total: job.total } : {})} />
    </li>
  );
};

/** What a finished job's line says of how it ended. */
const RESULTS: Readonly<Record<Exclude<JobView["state"], "running">, string>> = {
  done: "Done",
  stopped: "Stopped",
  failed: "Failed",
};

/** A finished job's line: a mark, its name, how it ended and when; a failure opens to say why. */
const Finished = ({ job, now }: { readonly job: JobView; readonly now: number }) => {
  const state = job.state as keyof typeof RESULTS;
  const line = (
    <>
      <span className="job-mark" aria-hidden="true">
        {state === "done" ? "✓" : state === "failed" ? "!" : "–"}
      </span>
      <Truncate className="job-title" text={job.title} />
      <span className="job-result muted">
        {RESULTS[state]}
        {job.ended !== undefined && ` · ${agoText(job.ended, now)}`}
      </span>
    </>
  );
  return (
    <li className="job-line" data-state={state}>
      {state === "failed" && job.label ? (
        <details>
          <summary>{line}</summary>
          <p className="job-why">{job.label}</p>
        </details>
      ) : (
        <div className="job-line-body">{line}</div>
      )}
    </li>
  );
};

/** The list Activity opens: running jobs as cards, then what finished lately. */
export const ActivityList = (props: { readonly jobs: readonly JobView[] }) => {
  const now = useNow();
  const running = props.jobs.filter((j) => j.state === "running");
  const finished = props.jobs.filter((j) => j.state !== "running").slice(0, 8);
  return (
    <div className="activity">
      {props.jobs.length === 0 && <p className="muted">Nothing has run since the app started.</p>}
      {running.length > 0 && (
        <section aria-labelledby="activity-running">
          <h3 id="activity-running">Running</h3>
          <ol className="job-cards">
            {running.map((j) => (
              <Running key={j.id} job={j} />
            ))}
          </ol>
        </section>
      )}
      {finished.length > 0 && (
        <section aria-labelledby="activity-finished">
          <h3 id="activity-finished">Finished</h3>
          <ol className="job-lines">
            {finished.map((j) => (
              <Finished key={j.id} job={j} now={now} />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
};

/** Activity's button in the top bar, opening its list. */
export const Activity = () => {
  const { jobs } = useShell();
  const pop = usePopover();
  const running = jobs.some((j) => j.state === "running");
  return (
    <>
      <button
        type="button"
        className="btn btn--ghost btn--sm activity-button"
        aria-haspopup="dialog"
        data-running={running || undefined}
        {...pop.button}
      >
        {running && <span className="activity-ring" aria-hidden="true" />}
        <Truncate text={activityText(jobs)} />
      </button>
      {pop.open && (
        <Popover
          anchor={pop.anchor}
          label="Activity"
          align="end"
          width={380}
          className="activity-pop"
          onClose={pop.close}
        >
          <ActivityList jobs={jobs} />
        </Popover>
      )}
    </>
  );
};
