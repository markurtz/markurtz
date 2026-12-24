// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Web copies made in the background: once a tick changes, a folder is attached or the originals
 * are written, the page's pictures are synced to the staged host on this machine (the old Stage,
 * with no screen of its own), so the site beside the panel shows them as they now stand. Publish
 * uploads them. One run at a time; asks made while one runs are gathered into the next.
 *
 * @module
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { AlbumSync } from "../../../app/sync/plan.ts";
import { countsOf, type Held, media } from "./model.ts";

/** The edits of files that wait for Publish, as the copies lay them over the files' facts. */
export const heldEdits = (held: readonly Held[]): FileEditAsked[] =>
  held.flatMap(({ edit }) => {
    const { files, set, clear, add, remove } = edit;
    return files.length
      ? [
          {
            files,
            ...(set ? { set } : {}),
            ...(clear ? { clear } : {}),
            ...(add ? { add } : {}),
            ...(remove ? { remove } : {}),
          },
        ]
      : [];
  });

/** An edit of files as the sync's preview takes it. */
type FileEditAsked = Omit<Held["edit"], "cloud">;

/** Where the edits a page's copies carry are kept for the session. */
const CARRIED = "manage:carried:";

/** The edits the copies of a page carry, as kept: none when there are none or they can't be read. */
export const carriedOf = (album: string): Map<string, FileEditAsked> => {
  try {
    const raw = sessionStorage.getItem(CARRIED + album);
    const list = raw ? (JSON.parse(raw) as FileEditAsked[]) : [];
    return new Map(list.map((e) => [JSON.stringify(e), e]));
  } catch {
    return new Map();
  }
};

/** Keeps the edits a page's copies carry; storage that can't be written keeps them for now. */
const keepCarried = (album: string, carried: ReadonlyMap<string, FileEditAsked>): void => {
  try {
    if (carried.size)
      sessionStorage.setItem(CARRIED + album, JSON.stringify([...carried.values()]));
    else sessionStorage.removeItem(CARRIED + album);
  } catch {
    // The page's own memory still has them.
  }
};

/** No edits waiting. */
const NONE: readonly Held[] = [];

/** How long a page's copies wait after the last change before they are made. */
export const COPIES_WAIT = 800;

/**
 * Makes the copies once: looks at what a sync would do, and runs it when it does something.
 *
 * @param dropped Edits an earlier run's copies carried that no longer wait: what they set comes
 *   from the files again.
 */
export const makeCopies = async (
  album: string,
  held: readonly Held[] = [],
  dropped: readonly FileEditAsked[] = [],
): Promise<number> => {
  const edits = heldEdits(held);
  const { id, sync } = await media<{ id: string; sync: AlbumSync }>("/album-sync/preview", {
    album,
    ...(edits.length ? { held: edits } : {}),
    ...(dropped.length ? { dropped } : {}),
  });
  const c = countsOf(sync);
  const work = c.add + c.change + c.off;
  if (work) await media<unknown>(`/cloud/${id}/run`, {});
  return work;
};

/**
 * The page's background copies: `again` asks for them, and `making` says one is on its way. A
 * client gallery's photos go up at Send instead, so `on` is false there. The copies carry the
 * edits waiting for Publish, so the site shows them now, and are made again as those change: a
 * Discard makes them again without.
 */
export const useBackgroundCopies = (
  album: string,
  on: boolean,
  held: readonly Held[] = NONE,
): { readonly making: boolean; readonly again: () => void; readonly failed?: string } => {
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef(false);
  const asked = useRef(false);
  const edits = useRef(held);
  useEffect(() => {
    edits.current = held;
  }, [held]);
  // The edits the copies on the site carry, by their words: one dropped since is undone there.
  // Kept for the session, as the copies' own reload of the page would forget them.
  const carried = useRef<Map<string, FileEditAsked>>(undefined);
  const run = useCallback(async (): Promise<void> => {
    if (running.current) {
      asked.current = true;
      return;
    }
    running.current = true;
    setMaking(true);
    try {
      do {
        asked.current = false;
        const now = edits.current;
        const keys = new Set(heldEdits(now).map((e) => JSON.stringify(e)));
        carried.current ??= carriedOf(album);
        const dropped = [...carried.current].filter(([k]) => !keys.has(k)).map(([, e]) => e);
        // oxlint-disable-next-line no-await-in-loop -- one run at a time, by design
        await makeCopies(album, now, dropped);
        carried.current = new Map(heldEdits(now).map((e) => [JSON.stringify(e), e]));
        keepCarried(album, carried.current);
      } while (asked.current);
      setFailed(undefined);
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      running.current = false;
      setMaking(false);
    }
  }, [album]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const again = useCallback(() => {
    if (!on) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void run(), COPIES_WAIT);
  }, [on, run]);
  // The edits of files changed since the page opened: the copies follow them. An edit of a
  // picture only the site has goes to the site at Publish, so it makes no copies.
  const shown = useRef(JSON.stringify(heldEdits(held)));
  useEffect(() => {
    const now = JSON.stringify(heldEdits(held));
    if (now === shown.current) return;
    shown.current = now;
    again();
  }, [held, again]);
  return { making, again, ...(failed ? { failed } : {}) };
};
