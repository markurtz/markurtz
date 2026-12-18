// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Each picture's shape, its width over its height: the cloud copy's size when it has one, else the
 * shape of its thumbnail once that has loaded (kept for the session, so a view drawn again doesn't
 * reflow), else 3:2, a camera's usual shape.
 *
 * @module
 */

import { type SyntheticEvent, useCallback, useState } from "react";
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
  p.cloud?.width && p.cloud.height ? p.cloud.width / p.cloud.height : (measured.get(p.id) ?? USUAL);

/**
 * The shapes thumbnails have shown, and the handler that notes one as it loads: put it on the
 * gallery as `onLoadCapture`, since a load doesn't bubble. A tile is found by its `data-id`.
 */
export const useRatios = (): [ReadonlyMap<string, number>, (e: SyntheticEvent) => void] => {
  const [measured, setMeasured] = useState(seen);
  const onLoad = useCallback((e: SyntheticEvent) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.naturalWidth || !img.naturalHeight) return;
    const id = img.closest<HTMLElement>("[data-id]")?.dataset["id"];
    if (id === undefined) return;
    const ratio = img.naturalWidth / img.naturalHeight;
    if (Math.abs((seen.get(id) ?? 0) - ratio) < 0.01) return;
    seen = new Map(seen).set(id, ratio);
    setMeasured(seen);
  }, []);
  return [measured, onLoad];
};
