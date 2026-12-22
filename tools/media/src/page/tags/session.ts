// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Fast tagging's own state, for this session only (kept in the tab's session storage): the tags
 * pinned to keys 1 to 9, the tags used lately, and paint mode with the tags it paints.
 *
 * @module
 */

import { useSyncExternalStore } from "react";

/** How many tags the number keys hold. */
export const KEYS = 9;

/** How many recent tags are kept. */
export const RECENT = 8;

/** Fast tagging's state. */
export interface TagSession {
  /** The tag each of keys 1 to 9 holds, by index; an empty string for none. */
  readonly pinned: readonly string[];
  /** Tags lately used, newest first. */
  readonly recent: readonly string[];
  /** Whether a click or drag over pictures paints tags on them. */
  readonly painting: boolean;
  /** The tags paint puts on. */
  readonly palette: readonly string[];
}

/** Where it is kept, in session storage. */
export const SESSION_KEY = "media-app-tags";

/** A first session. */
export const NO_SESSION: TagSession = {
  pinned: Array.from({ length: KEYS }, () => ""),
  recent: [],
  painting: false,
  palette: [],
};

/** A list of strings kept, or none. */
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === "string") ? v : undefined;

/** The session as kept; a first one when nothing (or nothing right) is. */
const startOf = (kept: Storage | null): TagSession => {
  try {
    const got = JSON.parse(kept?.getItem(SESSION_KEY) ?? "{}") as Record<string, unknown>;
    const pinned = strings(got["pinned"]);
    return {
      pinned: pinned?.length === KEYS ? pinned : NO_SESSION.pinned,
      recent: strings(got["recent"])?.slice(0, RECENT) ?? [],
      painting: false,
      palette: strings(got["palette"]) ?? [],
    };
  } catch {
    return NO_SESSION;
  }
};

/** A session store: its state, who listens, and the ways to change it. */
export const createSession = (kept: Storage | null = globalThis.sessionStorage) => {
  let state = startOf(kept);
  const listeners = new Set<() => void>();
  const set = (next: Partial<TagSession>): void => {
    state = { ...state, ...next };
    try {
      const { painting: _p, ...rest } = state;
      kept?.setItem(SESSION_KEY, JSON.stringify(rest));
    } catch {
      // Storage refused: the session works on, unkept.
    }
    for (const l of listeners) l();
  };
  return {
    get: (): TagSession => state,
    subscribe: (l: () => void): (() => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** Pins a tag to a key (1 to 9), or to the first free one; another key holding it lets go. */
    pin: (tag: string, key?: number): number | undefined => {
      const free = state.pinned.findIndex((t) => t === "" || t === tag);
      const at = key === undefined ? free : key - 1;
      if (at < 0 || at >= KEYS) return undefined;
      set({ pinned: state.pinned.map((t, i) => (i === at ? tag : t === tag ? "" : t)) });
      return at + 1;
    },
    unpin: (key: number): void =>
      set({ pinned: state.pinned.map((t, i) => (i === key - 1 ? "" : t)) }),
    /** Keeps tags as just used. */
    used: (tags: readonly string[]): void =>
      set({ recent: [...new Set([...tags, ...state.recent])].slice(0, RECENT) }),
    paint: (painting: boolean): void => set({ painting }),
    setPalette: (palette: readonly string[]): void => set({ palette: [...new Set(palette)] }),
  };
};

/** A session store. */
export type Session = ReturnType<typeof createSession>;

/** The page's one session. */
let page: Session | undefined;

/** The page's session store, made the first time it is asked for. */
export const pageSession = (): Session => {
  page ??= createSession();
  return page;
};

/** Starts the page's session afresh: for tests. */
export const resetSession = (session?: Session): void => {
  page = session;
};

/** The session, and a part of it that re-renders the caller when it changes. */
export const useSession = <T>(pick: (s: TagSession) => T): [T, Session] => {
  const session = pageSession();
  return [useSyncExternalStore(session.subscribe, () => pick(session.get())), session];
};
