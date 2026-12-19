// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Each picture's shape, its width over its height: its size as the album gives it, else the shape
 * of its thumbnail once that has loaded (kept for the session, so a view drawn again doesn't
 * reflow), else 3:2, a camera's usual shape.
 *
 * @module
 */

import { type SyntheticEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Picture } from "../../api.ts";

/** A camera's usual shape, for a picture whose shape isn't known yet. */
export const USUAL = 3 / 2;

/** The shapes thumbnails showed this session, by picture id. */
let seen: ReadonlyMap<string, number> = new Map();

/** Forgets the shapes seen, as a fresh launch would. */
export const forgetRatios = (): void => {
  seen = new Map();
};

/** A picture's width over its height, as well as it is known. */
export const ratioOf = (p: Picture, measured: ReadonlyMap<string, number>): number =>
  p.width && p.height ? p.width / p.height : (measured.get(p.id) ?? USUAL);

/**
 * The shapes thumbnails have shown, and the handler that notes one as it loads: put it on the
 * gallery as `onLoadCapture`, since a load doesn't bubble. A tile is found by its `data-id`.
 *
 * @param needs Whether a picture's shape is wanted: one the album gives a size to isn't noted,
 *   so its thumbnail loading changes nothing.
 */
export const useRatios = (
  needs: (id: string) => boolean,
): [ReadonlyMap<string, number>, (e: SyntheticEvent) => void] => {
  const [measured, setMeasured] = useState(seen);
  // The latest test, for a load that comes in after a render: kept up to date once committed.
  const wanted = useRef(needs);
  useLayoutEffect(() => {
    wanted.current = needs;
  }, [needs]);
  const onLoad = useCallback((e: SyntheticEvent) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.naturalWidth || !img.naturalHeight) return;
    const id = img.closest<HTMLElement>("[data-id]")?.dataset["id"];
    if (id === undefined || !wanted.current(id)) return;
    const ratio = img.naturalWidth / img.naturalHeight;
    if (Math.abs((seen.get(id) ?? 0) - ratio) < 0.01) return;
    seen = new Map(seen).set(id, ratio);
    setMeasured(seen);
  }, []);
  return [measured, onLoad];
};
