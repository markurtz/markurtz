// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Settings, a panel from the top bar: Location history, where writes go (Production or Dev), the
 * site's Storage, and the library's lists (Tags, People and releases, Import faces from
 * Lightroom), each list a page of its own with a way back, then Keyboard shortcuts.
 *
 * @module
 */

import { useId, useState } from "react";
import { type Previewed, useMode, useSetDev } from "../api.ts";
import { ActionRow } from "../shared/ActionRow.tsx";
import { FacesTool } from "./Faces.tsx";
import { LocationHistory } from "./LocationHistory.tsx";
import { Storage } from "./Storage.tsx";
import { PeopleTool, TagsTool } from "./Tags.tsx";

/** Production or Dev: where Sync and site edits write. */
const WritesTo = () => {
  const mode = useMode();
  const dev = useSetDev();
  const help = useId();
  const name = useId();
  const on = mode.data?.dev === true;
  const choice = (label: string, isDev: boolean) => (
    <label>
      <input
        type="radio"
        name={name}
        checked={on === isDev}
        disabled={dev.isPending || mode.data === undefined}
        onChange={() => dev.mutate(isDev)}
      />
      {label}
    </label>
  );
  return (
    <section className="settings-part" aria-labelledby="settings-writes">
      <h3 id="settings-writes">Writes go to</h3>
      <div
        className="segmented"
        role="radiogroup"
        aria-labelledby="settings-writes"
        aria-describedby={help}
      >
        {choice("Production", false)}
        {choice("Dev", true)}
      </div>
      <small id={help} className="field-help">
        Production is the live site. Dev sends Sync and site edits to the dev site instead, to try
        them out; the top bar shows a Dev badge while it is on.
      </small>
      {dev.error && <p className="problem">{dev.error.message}</p>}
    </section>
  );
};

/** The library's lists, each a page of its own inside Settings. */
const PAGES = {
  tags: {
    label: "Tags",
    help: "Rename, merge or retire Who, What and Scene tags across every picture.",
  },
  people: {
    label: "People and releases",
    help: "Everyone tagged, and which of their pictures have a model release.",
  },
  faces: {
    label: "Import faces from Lightroom",
    help: "Tags each picture with the people Lightroom found in it. You review every picture first.",
  },
} as const;

/** A page inside Settings. */
type Page = keyof typeof PAGES;

/**
 * The window event that asks for Settings at a section, as `{ section }`. Whatever opens Settings
 * takes it (preventDefault), so the one asking knows it was heard.
 */
export const OPEN_SETTINGS = "media:open-settings";

/** The sections Settings can be opened at. */
export type SettingsSection = "location-history";

/** What Settings holds: its sections, or one of the library's pages. */
export const SettingsPanel = (props: {
  /** The section to open at, which takes the focus. */
  readonly at?: SettingsSection | undefined;
  /** Opens a previewed write in the review. */
  readonly onPreview: (preview: Previewed) => void;
  /** Shows the keyboard shortcuts. */
  readonly onShortcuts: () => void;
}) => {
  const [page, setPage] = useState<Page>();
  if (page !== undefined)
    return (
      <div className="settings settings--page">
        <button
          type="button"
          className="btn btn--ghost btn--sm back"
          onClick={() => setPage(undefined)}
        >
          ← Settings
        </button>
        <header>
          <h3>{PAGES[page].label}</h3>
          <p className="muted">{PAGES[page].help}</p>
        </header>
        {page === "tags" && <TagsTool onPreview={props.onPreview} />}
        {page === "people" && <PeopleTool />}
        {page === "faces" && <FacesTool onPreview={props.onPreview} />}
      </div>
    );
  return (
    <div className="settings">
      <LocationHistory focus={props.at === "location-history"} />
      <WritesTo />
      <Storage />
      <section className="settings-part" aria-labelledby="settings-library">
        <h3 id="settings-library">Library</h3>
        {(Object.keys(PAGES) as Page[]).map((id) => (
          <ActionRow
            key={id}
            label={PAGES[id].label}
            help={PAGES[id].help}
            onClick={() => setPage(id)}
          />
        ))}
        <ActionRow
          label="Keyboard shortcuts"
          help="Every key the app answers to. Press ? anywhere to see them."
          onClick={props.onShortcuts}
        />
      </section>
    </div>
  );
};
