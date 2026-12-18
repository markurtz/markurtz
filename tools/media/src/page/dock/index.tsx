// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The bar along the foot: four counters, Changes, Warnings, Jobs and History, each opening its
 * drawer upward.
 *
 * @module
 */

import { useState } from "react";
import { History } from "../History.tsx";
import { JobTray } from "../JobTray.tsx";
import { useShell } from "../shell/context.ts";
import { useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";

/** The drawers, by their counter. */
type Drawer = "changes" | "warnings" | "jobs" | "history";

export const Dock = () => {
  const { jobs, review } = useShell();
  const [changes, store] = useStore((s) => s.changes);
  const media = useMedia();
  const [open, setOpen] = useState<Drawer>();
  const warnings = [
    ...(media.data?.offline.map((f) => `${f} isn't there: is its drive plugged in?`) ?? []),
    ...(media.data?.problems ?? []),
    ...(media.data?.absent.map((a) => `${a.name}: ${a.to} has it, no folder here does`) ?? []),
    ...(media.data?.unsure ?? []),
    ...(media.data?.duplicates.map(
      (d) => `${d.files.map((f) => f.slice(f.lastIndexOf("/") + 1)).join(", ")}: the same pixels`,
    ) ?? []),
  ];
  const running = jobs.filter((j) => j.state === "running").length;
  const counter = (id: Drawer, name: string, count?: number) => (
    <button
      type="button"
      className="dock-counter"
      aria-expanded={open === id}
      onClick={() => setOpen(open === id ? undefined : id)}
    >
      {name}
      {count !== undefined && <small>{count}</small>}
    </button>
  );
  return (
    <div className="dock-bar">
      {open === "changes" && (
        <section className="dock-drawer" aria-label="Changes">
          <ul>
            {changes.map((c) => (
              <li key={c.id}>
                {c.title}
                <button type="button" className="link" onClick={() => store.dropChange(c.id)}>
                  Drop
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open === "warnings" && (
        <section className="dock-drawer" aria-label="Warnings">
          <ul className="problems">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </section>
      )}
      {open === "jobs" && (
        <section className="dock-drawer" aria-label="Jobs">
          <JobTray jobs={jobs} onHistory={() => setOpen("history")} />
        </section>
      )}
      {open === "history" && (
        <History
          onClose={() => setOpen(undefined)}
          onPreview={(preview) => {
            setOpen(undefined);
            review(preview);
          }}
        />
      )}
      {counter("changes", "Changes", changes.length)}
      {counter("warnings", "Warnings", warnings.length)}
      {counter("jobs", "Jobs", running)}
      {counter("history", "History")}
    </div>
  );
};
