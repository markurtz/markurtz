// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The small marks the whole window shares: where a picture is, how the next Sync changes it, a
 * state, and where a value came from. Each is written once here so tiles, table cells, pins,
 * timeline dots and the panel all look and read alike.
 *
 * @module
 */

import type { Mark, Status, Where } from "../api.ts";
import { KIND_WORDS, type Kind } from "../filters/states.ts";

/** Where a picture is, in words. */
export const WHERE_WORDS: Readonly<Record<Where, string>> = {
  both: "Mac and site",
  cloud: "Site only",
  local: "Mac only",
};

/** How the next Sync changes a picture, in words. */
export const MARK_WORDS: Readonly<Record<Mark, string>> = {
  new: "New",
  changed: "Changed",
  leaving: "Leaving",
};

/** Where a value came from: the file, a suggestion, an edit not saved, or saved but not sent. */
export type Source = "file" | "suggested" | "changed" | "saved";

/** Each source, in words. */
export const SOURCE_WORDS: Readonly<Record<Source, string>> = {
  file: "From the file",
  suggested: "Suggested",
  changed: "Changed",
  saved: "Saved",
};

/** Where a picture is: a small dot, its words for screen readers and on hover. */
export const WhereMark = ({ where }: { readonly where: Where }) => (
  <span className={`where-mark ${where}`} title={WHERE_WORDS[where]}>
    <span className="vh">{WHERE_WORDS[where]}</span>
  </span>
);

/** How the next Sync changes a picture. */
export const SyncMark = ({ mark }: { readonly mark: Mark }) => (
  <span className={`sync-mark ${mark}`}>{MARK_WORDS[mark]}</span>
);

/** The kind of change at the next Sync each status means; none for a picture with nothing to do. */
const SYNC_OF_STATUS: Partial<Readonly<Record<Status, "pending" | "blocked">>> = {
  ready: "pending",
  changed: "pending",
  deselected: "pending",
  blocked: "blocked",
};

/** Each pending status's kind of change. */
const KIND_OF_STATUS: Partial<Readonly<Record<Status, Kind>>> = {
  ready: "new",
  changed: "edited",
  deselected: "removing",
};

/**
 * What the next Sync does with a picture, as a round chip: New, Edited or Removing, or Blocked
 * in amber with why on hover; nothing when it is up to date.
 */
export const StatusMark = (props: {
  readonly status: Status;
  readonly why?: readonly string[] | undefined;
}) => {
  const sync = SYNC_OF_STATUS[props.status];
  if (!sync) return null;
  const kind = KIND_OF_STATUS[props.status];
  return (
    <span
      className={`badge ${sync}`}
      {...(props.why?.length ? { title: props.why.join(", ") } : {})}
    >
      {kind ? KIND_WORDS[kind].name : "Blocked"}
    </span>
  );
};

/**
 * Where a value came from, with the reason for a suggestion (such as "Timeline" or "neighbor
 * IMG_2101"). Clicking it, where the caller allows, shows the old and new value and why.
 */
export const SourceMark = (props: {
  readonly source: Source;
  readonly reason?: string | undefined;
  readonly onOpen?: (() => void) | undefined;
  /** For a picture only the site has: its values come from the site, not a file. */
  readonly site?: boolean | undefined;
}) => {
  const said = props.site && props.source === "file" ? "From the site" : SOURCE_WORDS[props.source];
  const words = `${said}${props.reason ? `: ${props.reason}` : ""}`;
  return props.onOpen ? (
    <button
      type="button"
      className={`source-mark ${props.source}`}
      title={words}
      onClick={props.onOpen}
    >
      <span className="vh">{words}</span>
    </button>
  ) : (
    <span className={`source-mark ${props.source}`} title={words}>
      <span className="vh">{words}</span>
    </span>
  );
};
