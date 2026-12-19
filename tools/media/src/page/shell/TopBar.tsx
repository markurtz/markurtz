// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The top bar: the lockup, the Dev badge while the app writes to the dev site, the album
 * switcher's place, then Activity (what is running, with how far), History and Settings.
 *
 * @module
 */

import mark from "@markurtz/icons/mark.svg";
import { type ReactNode, useEffect, useState } from "react";
import { useMode } from "../api.ts";
import { SidePanel } from "../shared/Dialog.tsx";
import {
  Activity,
  HistoryList,
  OPEN_SETTINGS,
  SettingsPanel,
  type SettingsSection,
} from "../tools/index.tsx";
import { useShell } from "./context.ts";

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
  const [at, setAt] = useState<SettingsSection>();
  const close = (): void => {
    setPanel(undefined);
    setAt(undefined);
  };
  useEffect(() => {
    /** Another part of the window asks for Settings at a section, such as the map. */
    const asked = (e: Event): void => {
      e.preventDefault();
      setAt((e as CustomEvent<{ section?: SettingsSection }>).detail?.section);
      setPanel("settings");
    };
    globalThis.addEventListener(OPEN_SETTINGS, asked);
    return () => globalThis.removeEventListener(OPEN_SETTINGS, asked);
  }, []);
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
        <span
          className="dev-badge"
          title="Sync and site edits write to the dev site. Change it in Settings."
        >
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
      </span>
      {panel === "history" && (
        <SidePanel label="History" onClose={close}>
          <HistoryList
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
          <SettingsPanel
            at={at}
            onPreview={(preview) => {
              close();
              review(preview);
            }}
            onShortcuts={() => {
              close();
              props.onHelp();
            }}
          />
        </SidePanel>
      )}
    </header>
  );
};
