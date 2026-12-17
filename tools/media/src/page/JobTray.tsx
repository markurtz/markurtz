// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { answer, api, type JobView } from "./api.ts";

/** A running job: its title, a bar, how far, what it is on, and Stop. */
const Running = ({ job }: { readonly job: JobView }) => (
  <li className="job running">
    <span className="job-title">{job.title}</span>
    {job.total ? (
      <progress aria-label={job.title} max={job.total} value={job.done} />
    ) : (
      <progress aria-label={job.title} />
    )}
    <small>
      {job.total ? `${job.done} of ${job.total}` : "Working"}
      {job.label && ` · ${job.label}`}
    </small>
    <button
      type="button"
      className="btn btn--ghost btn--sm"
      onClick={() => void answer(api.jobs[":id"].stop.$post({ param: { id: String(job.id) } }))}
    >
      Stop
    </button>
  </li>
);

/** A finished job, small: done, stopped, or failed with why. */
const Finished = ({ job }: { readonly job: JobView }) => (
  <li className={`job ${job.state}`} title={job.label}>
    <span className="dot" aria-hidden="true" />
    <span className="job-title">{job.title}</span>
    <small>
      {job.state === "done"
        ? "Done"
        : `${job.state === "stopped" ? "Stopped" : "Failed"}${job.label ? `: ${job.label}` : ""}`}
    </small>
  </li>
);

/**
 * The activity bar along the foot: running jobs with their progress, the last few finished, and
 * the history of changes.
 */
export const JobTray = (props: {
  readonly jobs: readonly JobView[];
  readonly onHistory: () => void;
}) => {
  const running = props.jobs.filter((j) => j.state === "running");
  const finished = props.jobs
    .filter((j, i, all) => j.state !== "running" && all.findIndex((k) => k.title === j.title) === i)
    .slice(0, running.length ? 1 : 3);
  return (
    <footer className="tray" aria-label="Activity">
      <ol className="jobs">
        {props.jobs.length === 0 && <li className="muted">Nothing running.</li>}
        {running.map((j) => (
          <Running key={j.id} job={j} />
        ))}
        {finished.map((j) => (
          <Finished key={j.id} job={j} />
        ))}
      </ol>
      <button type="button" className="btn btn--ghost btn--sm" onClick={props.onHistory}>
        History
      </button>
    </footer>
  );
};
