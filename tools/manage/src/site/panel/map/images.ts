// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The pins as images the map draws: a known place a solid ink dot ringed in teal, an estimated
 * one hollow with a dashed ring, one moved and not saved ringed in the unsaved edits blue; a
 * selected pin is larger and filled teal. Each is drawn here pixel by pixel, so the map needs no
 * canvas or network for them, at twice the size for sharp screens.
 *
 * @module
 */

import type { MapColors } from "./style.ts";

/** How a pin's place is known. */
export type PinKind = "known" | "estimated" | "moved";

/** The pin kinds, in the legend's order. */
export const PIN_KINDS: readonly PinKind[] = ["known", "estimated", "moved"];

/** The pixels drawn for each pixel the screen shows. */
export const PIXEL_RATIO = 2;

/** An image as the map takes it. */
export interface PinImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** The image's name for a kind of pin, selected or not. */
export const imageName = (kind: PinKind, picked: boolean): string =>
  `pin-${kind}${picked ? "-picked" : ""}`;

/** A color as red, green, blue from `#rrggbb`. */
export const rgbOf = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** Dashes around a ring: how many, and the share of each that is drawn. */
const DASHES = 8;
const DASH_ON = 0.55;

/**
 * A pin's image: a disc with a ring, its edges smoothed by sampling each pixel four times.
 *
 * @param kind - How the place is known.
 * @param picked - Whether the picture is selected.
 * @param c - The theme's colors.
 */
export const pinImage = (kind: PinKind, picked: boolean, c: MapColors): PinImage => {
  // Sizes in screen pixels: the disc's radius and the ring's width.
  const radius = picked ? 9 : 7;
  const ring = kind === "moved" ? 3 : 2;
  const size = (radius + 2) * 2 * PIXEL_RATIO;
  const fill = picked ? c.teal : kind === "estimated" ? undefined : c.ink;
  const stroke = kind === "moved" ? c.blue : picked ? c.bg : c.teal;
  const dashed = kind === "estimated";
  const fillRgb = fill ? rgbOf(fill) : rgbOf(c.teal);
  const fillAlpha = fill ? 1 : 0.22;
  const strokeRgb = rgbOf(stroke);
  const data = new Uint8Array(size * size * 4);
  const middle = size / 2;
  const outer = radius * PIXEL_RATIO;
  const inner = (radius - ring) * PIXEL_RATIO;
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) {
      let ringHits = 0;
      let fillHits = 0;
      for (const [sx, sy] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ] as const) {
        const dx = x + sx - middle;
        const dy = y + sy - middle;
        const d = Math.hypot(dx, dy);
        if (d > outer) continue;
        if (d <= inner) {
          fillHits += 1;
          continue;
        }
        const turn = (Math.atan2(dy, dx) / (2 * Math.PI) + 1) * DASHES;
        if (!dashed || turn % 1 < DASH_ON) ringHits += 1;
      }
      const at = (y * size + x) * 4;
      const ringA = ringHits / 4;
      const fillA = (fillHits / 4) * fillAlpha;
      const alpha = ringA + fillA;
      if (!alpha) continue;
      for (let k = 0; k < 3; k += 1)
        data[at + k] = Math.round(
          ((strokeRgb[k] as number) * ringA + (fillRgb[k] as number) * fillA) / alpha,
        );
      data[at + 3] = Math.round(Math.min(1, alpha) * 255);
    }
  return { width: size, height: size, data };
};

/** Every pin image for a theme, by name. */
export const pinImages = (c: MapColors): [string, PinImage][] =>
  PIN_KINDS.flatMap((kind) =>
    [false, true].map((picked): [string, PinImage] => [
      imageName(kind, picked),
      pinImage(kind, picked, c),
    ]),
  );
