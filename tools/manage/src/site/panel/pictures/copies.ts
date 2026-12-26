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
import { carriedFor, countsOf, type Held, keepCarried, media } from "./model.ts";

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
  const look = (leave: readonly string[] = []) =>
    media<{ id: string; sync: AlbumSync }>("/album-sync/preview", {
      album,
      // Always said, even when none wait: left out, the tool would read the list it keeps, which
      // may still hold edits discarded a moment ago.
      held: edits,
      ...(dropped.length ? { dropped } : {}),
      ...(leave.length ? { leave } : {}),
    });
  let { id, sync } = await look();
  // A file whose own words would replace other words on the site waits for Send, which names
  // them: copies made in the background never change what was typed. A discarded edit's words
  // do come from the file again.
  const undone = new Set(dropped.flatMap((d) => d.files));
  const wait = [...sync.send, ...sync.update].flatMap((l) =>
    l.replaces?.length && l.file !== undefined && !undone.has(l.file) ? [l.file] : [],
  );
  if (wait.length) ({ id, sync } = await look(wait));
  const c = countsOf(sync);
  const work = c.add + c.change + c.off;
  if (work) await media<unknown>(`/previews/${id}/run`, {});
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
  // The album and its edits together: a run reads both as they are now, never one album's edits
  // for another.
  const edits = useRef({ album, held });
  const alive = useRef(true);
  useEffect(() => {
    edits.current = { album, held };
  }, [album, held]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // The edits the copies on the site carry, by their words: one dropped since is undone there.
  // Kept on this machine with the edits waiting, as the copies' own reload of the page, a closed
  // tab or another tab would forget them.
  const run = useCallback(async (): Promise<void> => {
    if (running.current) {
      asked.current = true;
      return;
    }
    running.current = true;
    setMaking(true);
    let why: string | undefined;
    do {
      asked.current = false;
      const { album: of, held: now } = edits.current;
      const keys = new Set(heldEdits(now).map((e) => JSON.stringify(e)));
      const carried = carriedFor(of) as readonly FileEditAsked[];
      const dropped = carried.filter((e) => !keys.has(JSON.stringify(e)));
      try {
        // oxlint-disable-next-line no-await-in-loop -- one run at a time, by design
        await makeCopies(of, now, dropped);
        keepCarried(of, heldEdits(now));
        why = undefined;
      } catch (e) {
        // A change asked for meanwhile (a Discard, a newer edit) still gets its run.
        why = (e as Error).message;
      }
    } while (asked.current && alive.current);
    running.current = false;
    if (!alive.current) return;
    setFailed(why);
    setMaking(false);
  }, []);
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
    // The edits kept on this machine arriving as the page opens are what the copies carry
    // already: nothing to make again.
    if (now === JSON.stringify(carriedFor(album))) return;
    again();
  }, [album, held, again]);
  return { making, again, ...(failed ? { failed } : {}) };
};
