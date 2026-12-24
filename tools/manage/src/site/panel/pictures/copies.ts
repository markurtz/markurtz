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
import { countsOf, media } from "./model.ts";

/** How long a page's copies wait after the last change before they are made. */
export const COPIES_WAIT = 800;

/** Makes the copies once: looks at what a sync would do, and runs it when it does something. */
export const makeCopies = async (album: string): Promise<number> => {
  const { id, sync } = await media<{ id: string; sync: AlbumSync }>("/album-sync/preview", {
    album,
  });
  const c = countsOf(sync);
  const work = c.add + c.change + c.off;
  if (work) await media<unknown>(`/cloud/${id}/run`, {});
  return work;
};

/**
 * The page's background copies: `again` asks for them, and `making` says one is on its way. A
 * client gallery's photos go up at Send instead, so `on` is false there.
 */
export const useBackgroundCopies = (
  album: string,
  on: boolean,
): { readonly making: boolean; readonly again: () => void; readonly failed?: string } => {
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef(false);
  const asked = useRef(false);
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
        // oxlint-disable-next-line no-await-in-loop -- one run at a time, by design
        await makeCopies(album);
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
  return { making, again, ...(failed ? { failed } : {}) };
};
