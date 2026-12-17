// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { answer, api, type JobView } from "./api.ts";

export const JobTray = ({ jobs }: { readonly jobs: readonly JobView[] }) => (
  <footer className="tray" aria-label="Jobs">
    {jobs.length === 0 && <span className="muted">No jobs yet.</span>}
    {jobs.slice(0, 6).map((j) => (
      <div key={j.id} className={`job ${j.state}`} title={j.label}>
        <span>{j.title}</span>
        {j.state === "running" ? (
          <>
            <progress max={j.total || 1} value={j.done} />
            <button
              type="button"
              className="btn btn--sm"
              onClick={() =>
                void answer(api.jobs[":id"].stop.$post({ param: { id: String(j.id) } }))
              }
            >
              Stop
            </button>
          </>
        ) : (
          <small>
            {j.state === "done"
              ? "Done"
              : `${j.state === "stopped" ? "Stopped" : "Failed"}: ${j.label}`}
          </small>
        )}
      </div>
    ))}
  </footer>
);
