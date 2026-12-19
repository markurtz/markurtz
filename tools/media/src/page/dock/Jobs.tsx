// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { answer, api, type JobView } from "../api.ts";
import { useShell } from "../shell/context.ts";

/** A running job: its title, a bar, how far, what it is on, and Stop. */
const Running = ({ job }: { readonly job: JobView }) => {
  const { tell } = useShell();
  const stop = (): void =>
    void answer(api.jobs[":id"].stop.$post({ param: { id: String(job.id) } })).catch(
      (error: unknown) =>
        tell({ text: `${job.title} didn't stop: ${(error as Error).message}`, tone: "problem" }),
    );
  return (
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
      <button type="button" className="btn btn--ghost btn--sm" onClick={stop}>
        Stop
      </button>
    </li>
  );
};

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

/** The Jobs drawer: running work with its progress and Stop, then what finished lately. */
export const JobsDrawer = (props: { readonly jobs: readonly JobView[] }) => {
  const running = props.jobs.filter((j) => j.state === "running");
  const finished = props.jobs.filter((j) => j.state !== "running").slice(0, 8);
  return (
    <section className="dock-drawer" aria-label="Jobs">
      <ol className="jobs">
        {props.jobs.length === 0 && <li className="muted">Nothing running.</li>}
        {running.map((j) => (
          <Running key={j.id} job={j} />
        ))}
        {finished.map((j) => (
          <Finished key={j.id} job={j} />
        ))}
      </ol>
    </section>
  );
};
