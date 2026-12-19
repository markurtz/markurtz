// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The rule every pop-over, menu and panel keeps: one open at a time, unless one opens from inside
 * another, as a row's menu does in a list that is itself a pop-over. Opening one closes every
 * other that is not one it opened from; Esc closes the one on top only; a press outside one, and
 * outside every one opened from it, closes it. A dialog or side panel opening closes them all, and
 * lends its own box for them to draw in, so they show over it.
 *
 * @module
 */

import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
} from "react";

/** One pop-over open now. */
export interface Layer {
  /** The pop-over it opened from, if it opened from one. */
  readonly parent: Layer | undefined;
  readonly close: () => void;
  /** Whether a press here lands on it or what opens it. */
  readonly contains: (target: Node) => boolean;
}

/** The pop-overs open now, oldest first. */
const open: Layer[] = [];

/** Whether `layer` is `of` or opened from it, at any depth. */
const isFrom = (layer: Layer | undefined, of: Layer): boolean =>
  layer !== undefined && (layer === of || isFrom(layer.parent, of));

/** Closes every pop-over open now. */
export const closeLayers = (): void => {
  for (const layer of open.toReversed()) layer.close();
};

/** The pop-over the parts below were drawn in, if any: one opened there is its child. */
export const LayerParent = createContext<Layer | undefined>(undefined);

/** Where pop-overs and tips are drawn: an open dialog's box, else the page. */
export const LayerRoot = createContext<HTMLElement | null>(null);

/** Where pop-overs and tips are drawn from here. */
export const useLayerRoot = (): HTMLElement => useContext(LayerRoot) ?? document.body;

/**
 * Keeps the caller open as a pop-over while it is shown: closes the others it did not open from
 * as it opens, and closes it on Esc while it is on top, or on a press outside it and outside every
 * pop-over opened from it.
 *
 * @param inside The pop-over itself and what opens it: a press on either isn't outside.
 * @returns The layer, for {@link LayerParent} around what it shows.
 */
export const useDismiss = (
  onClose: () => void,
  inside: readonly RefObject<HTMLElement | null>[],
): Layer => {
  const parent = useContext(LayerParent);
  const close = useEffectEvent(() => onClose());
  const within = useEffectEvent((target: Node) =>
    inside.some((r) => r.current?.contains(target) === true),
  );
  const [layer] = useState<Layer>(() => ({
    parent,
    close: () => close(),
    contains: (target) => within(target),
  }));
  useEffect(() => {
    for (const other of open.toReversed()) if (!isFrom(layer, other)) other.close();
    open.push(layer);
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || open.at(-1) !== layer) return;
      e.preventDefault();
      layer.close();
    };
    const press = (e: PointerEvent): void => {
      const target = e.target;
      const held =
        target instanceof Node && open.some((l) => isFrom(l, layer) && l.contains(target));
      if (!held) layer.close();
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", press, true);
    return () => {
      open.splice(open.indexOf(layer), 1);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", press, true);
    };
  }, [layer]);
  return layer;
};
