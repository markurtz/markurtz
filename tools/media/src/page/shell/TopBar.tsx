// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The top bar: the lockup, the album switcher's place, then Activity (what is running, with how
 * far), History, Settings, the Dev badge while the app writes to the dev site, the tools and the
 * shortcuts.
 *
 * @module
 */

import mark from "@markurtz/icons/mark.svg";
import { type ReactNode, useState } from "react";
import { type JobView, useMode } from "../api.ts";
import { HistoryDrawer, JobsDrawer } from "../dock/index.tsx";
import { SidePanel } from "../shared/Dialog.tsx";
import { Popover, usePopover } from "../shared/Popover.tsx";
import { IconButton, Truncate } from "../shared/Tip.tsx";
import { ToolsMenu } from "../tools/index.tsx";
import { SettingsTool } from "../tools/Settings.tsx";
import { useShell } from "./context.ts";

/** What Activity's button says: the first job running and how far, or Activity. */
export const activityText = (jobs: readonly JobView[]): string => {
  const job = jobs.find((j) => j.state === "running");
  if (!job) return "Activity";
  return job.total ? `${job.title} ${Math.floor((job.done / job.total) * 100)}%` : job.title;
};

/** Activity: a button saying what runs, opening the list of jobs running and lately done. */
const Activity = () => {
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
          width={360}
          className="activity-pop"
          onClose={pop.close}
        >
          <JobsDrawer jobs={jobs} />
        </Popover>
      )}
    </>
  );
};

/** The panels the top bar opens. */
type Panel = "history" | "settings";

export const TopBar = (props: {
  readonly onHelp: () => void;
  /** The album switcher, in its place after the lockup. */
  readonly switcher?: ReactNode;
}) => {
  const mode = useMode();
  const { review, cloud } = useShell();
  const [panel, setPanel] = useState<Panel>();
  const close = (): void => setPanel(undefined);
  const isDev = mode.data?.dev === true;
  return (
    <header className="top">
      <span className="lockup">
        <img className="mk" src={mark} width="28" height="28" alt="" />
        <span className="vh">markurtz media</span>
        <span aria-hidden="true">
          mar<span className="lockup-k">k</span>urtz <span className="lockup-app">media</span>
        </span>
      </span>
      {isDev && (
        <span className="dev-badge" title="Jobs write to the dev site instead of production.">
          Dev
        </span>
      )}
      <div className="top-switcher">{props.switcher}</div>
      <span className="top-end">
        <Activity />
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-haspopup="dialog"
          onClick={() => setPanel("history")}
        >
          History
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-haspopup="dialog"
          onClick={() => setPanel("settings")}
        >
          Settings
        </button>
        <ToolsMenu />
        <IconButton label="Keyboard shortcuts" onClick={props.onHelp}>
          ?
        </IconButton>
      </span>
      {panel === "history" && (
        <SidePanel label="History" onClose={close}>
          <HistoryDrawer
            onFiles={(preview) => {
              close();
              review(preview);
            }}
            onCloud={(preview) => {
              close();
              cloud(preview);
            }}
          />
        </SidePanel>
      )}
      {panel === "settings" && (
        <SidePanel label="Settings" onClose={close}>
          <SettingsTool />
        </SidePanel>
      )}
    </header>
  );
};
