// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One picture at a time: the one the keyboard is on (else the first shown), large, with arrows to
 * the one before and after.
 *
 * @module
 */

import type { Picture } from "../../api.ts";
import { pictureThumb } from "../../shared/Tile.tsx";
import { nameOf, useShown } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";

export const SingleView = () => {
  const shown = useShown();
  const [focus, store] = useStore((s) => s.focus);
  const at = Math.max(
    0,
    shown.findIndex((p) => p.id === focus),
  );
  const p = shown[at];
  if (!p) return null;
  // The arrows are off at either end, so there is always a picture to go to.
  const go = (by: number): void => store.pick((shown[at + by] as Picture).id);
  const src = pictureThumb(p, "preview");
  return (
    <figure className="single">
      {src && <img src={src} alt={p.facts.alt ?? ""} />}
      <figcaption>
        <button
          type="button"
          aria-label="The picture before"
          disabled={at === 0}
          onClick={() => go(-1)}
        >
          ←
        </button>
        <span>{nameOf(p)}</span>
        <button
          type="button"
          aria-label="The picture after"
          disabled={at === shown.length - 1}
          onClick={() => go(1)}
        >
          →
        </button>
      </figcaption>
    </figure>
  );
};
