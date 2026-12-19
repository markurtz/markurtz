// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Each picture's one state with the album open, in three groups of three: on the site (Public,
 * Client, Draft), changing at the next Sync (New, Edited, Removing), and not syncing (Blocked, Not
 * included, Site only). Each comes from where the picture's files stand with the album, or from
 * what the cloud has of a picture with no files here.
 *
 * @module
 */

import type { AlbumId, Picture, Status } from "../api.ts";

/**
 * A picture's status with an album: its local files' standing there, else what the cloud has
 * (a draft, or on the site). A picture with neither has none.
 */
export const statusOf = (p: Picture, album: AlbumId | undefined): Status | undefined => {
  const own = p.stack?.standings.find((s) => s.to === album)?.status;
  if (own) return own;
  if (!p.cloud) return undefined;
  if (p.cloud.ref.album.startsWith("studio/clients/")) return "client";
  return p.cloud.draft ? "draft" : "public";
};

/** The three groups of states. */
export type StateGroup = "site" | "next" | "held";

/** A picture's state. */
export type State =
  | "public"
  | "client"
  | "draft"
  | "new"
  | "edited"
  | "removing"
  | "blocked"
  | "not-included"
  | "site-only";

/** A state's name and what it means. */
export interface StateWords {
  readonly state: State;
  readonly name: string;
  readonly meaning: string;
}

/** The groups in order, each with its states in order. */
export const STATE_GROUPS: readonly {
  readonly group: StateGroup;
  readonly name: string;
  readonly states: readonly StateWords[];
}[] = [
  {
    group: "site",
    name: "On the site",
    states: [
      { state: "public", name: "Public", meaning: "Anyone can see it." },
      { state: "client", name: "Client", meaning: "Only people with the gallery's link." },
      { state: "draft", name: "Draft", meaning: "Sent, hidden until published." },
    ],
  },
  {
    group: "next",
    name: "Changing at next Sync",
    states: [
      { state: "new", name: "New", meaning: "Will be uploaded." },
      { state: "edited", name: "Edited", meaning: "Will be updated." },
      { state: "removing", name: "Removing", meaning: "Will be taken off." },
    ],
  },
  {
    group: "held",
    name: "Not syncing",
    states: [
      { state: "blocked", name: "Blocked", meaning: "Missing something it needs to go." },
      {
        state: "not-included",
        name: "Not included",
        meaning: "The folder's Include setting or an exclude leaves it out.",
      },
      { state: "site-only", name: "Site only", meaning: "On the site, with no file on this Mac." },
    ],
  },
];

/** Every state's words, by state. */
export const STATE_WORDS: Readonly<Record<State, StateWords>> = Object.fromEntries(
  STATE_GROUPS.flatMap((g) => g.states.map((s) => [s.state, s])),
) as Record<State, StateWords>;

/** Each state's group. */
const GROUP_OF: Readonly<Record<State, StateGroup>> = Object.fromEntries(
  STATE_GROUPS.flatMap((g) => g.states.map((s) => [s.state, g.group])),
) as Record<State, StateGroup>;

/** A state's group. */
export const stateGroupOf = (state: State): StateGroup => GROUP_OF[state];

/** The state each status of a picture's files is. */
export const STATE_OF_STATUS: Readonly<Record<Status, State>> = {
  public: "public",
  client: "client",
  draft: "draft",
  ready: "new",
  changed: "edited",
  deselected: "removing",
  blocked: "blocked",
  "not selected": "not-included",
  missing: "site-only",
};

/**
 * A picture's state with an album: site only with no files here; else its files' standing there,
 * else what the cloud has; and not included with neither (no attached place takes it).
 */
export const stateOf = (p: Picture, album: AlbumId | undefined): State => {
  if (!p.stack) return "site-only";
  const status = statusOf(p, album);
  return status ? STATE_OF_STATUS[status] : "not-included";
};
