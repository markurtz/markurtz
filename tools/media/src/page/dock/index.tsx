// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The bar along the foot: four counters, Changes, Warnings, Jobs and History, each opening its
 * drawer upward, and at its end Tags for the pictures picked, with paint's state. It also listens
 * for the quick tag keys and paint, which work whatever is open.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { answer, api, type Change, type CloudPreview } from "../api.ts";
import { useCloudChanges } from "../changes/index.tsx";
import { useShell } from "../shell/context.ts";
import { useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { Tagging, useTagKeys } from "../tags/index.tsx";
import { leafOf } from "../tags/model.ts";
import { useSession } from "../tags/session.ts";
import { ChangesDrawer, useWaiting } from "./Changes.tsx";
import { CloudReview } from "./CloudReview.tsx";
import { HistoryDrawer } from "./History.tsx";
import { JobsDrawer } from "./Jobs.tsx";
import { WarningsDrawer } from "./Warnings.tsx";
import { warningsOf } from "./warnings.ts";
import "./dock.css";

/** The drawers, by their counter. */
type Drawer = "changes" | "warnings" | "jobs" | "history" | "tags";

export const Dock = () => {
  const { jobs, review } = useShell();
  const [changes] = useStore((s) => s.changes);
  const [album] = useStore((s) => s.album);
  const media = useMedia();
  const [painting, session] = useSession((s) => s.painting);
  const [palette] = useSession((s) => s.palette);
  const [open, setOpen] = useState<Drawer>();
  const [cloud, setCloud] = useState<{ preview: CloudPreview; sent?: readonly Change[] }>();
  const { taken } = useCloudChanges();
  useTagKeys();
  // Always on, so cloud edits written by the review leave the waiting list whatever is open.
  const waiting = useWaiting();
  const moved = useQuery({
    queryKey: ["moved"],
    queryFn: () => answer(api.history.moved.$get()),
  });
  const groups = useMemo(
    () => warningsOf(media.data, album, moved.data?.lines),
    [media.data, album, moved.data],
  );
  const warnings = groups.reduce((n, g) => n + g.lines.length, 0);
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
  /** Opens a cloud review, closing the drawer it came from. */
  const toCloud = (preview: CloudPreview, sent?: readonly Change[]): void => {
    setOpen(undefined);
    setCloud(sent ? { preview, sent } : { preview });
  };
  return (
    <div className="dock-bar">
      {open === "changes" && <ChangesDrawer onCloud={toCloud} waiting={waiting} />}
      {open === "warnings" && <WarningsDrawer groups={groups} />}
      {open === "jobs" && <JobsDrawer jobs={jobs} />}
      {open === "history" && (
        <HistoryDrawer
          onCloud={toCloud}
          onFiles={(preview) => {
            setOpen(undefined);
            review(preview);
          }}
        />
      )}
      {open === "tags" && (
        <section className="dock-drawer dock-drawer--end" aria-label="Tags">
          <Tagging />
        </section>
      )}
      {counter("changes", "Changes", changes.length)}
      {counter("warnings", "Warnings", warnings)}
      {counter("jobs", "Jobs", running)}
      {counter("history", "History")}
      <span className="dock-end">
        {painting && (
          <button
            type="button"
            className="dock-painting"
            title="Stop painting"
            onClick={() => session.paint(false)}
          >
            Painting {palette.length ? palette.map(leafOf).join(", ") : "nothing yet"} · Esc
          </button>
        )}
        {counter("tags", "Tags")}
      </span>
      {cloud && (
        <CloudReview
          key={cloud.preview.id}
          preview={cloud.preview}
          onClose={() => setCloud(undefined)}
          onWritten={() => {
            // The changes it was sent leave the list, for the pictures it wrote; the rest stay.
            if (cloud.sent) taken(cloud.sent);
          }}
        />
      )}
    </div>
  );
};
