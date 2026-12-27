// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The pins as images: drawn pixel by pixel, a solid disc for a known place, a blue ring for a
// move not saved, larger and teal when selected.
import { describe, expect, test } from "vitest";
import { imageName, pinImages, PIXEL_RATIO } from "../../../../../src/site/panel/map/images.ts";

/** A theme's colors, each one easy to tell. */
const COLORS = {
  bg: "#f0f1f2",
  ink: "#101112",
  muted: "#808182",
  line: "#a0a1a2",
  teal: "#2f8c87",
  amber: "#86590a",
  blue: "#4f6fa6",
};
const INK = [16, 17, 18, 255];
const TEAL = [47, 140, 135, 255];
const BLUE = [79, 111, 166, 255];

const images = new Map(pinImages(COLORS));
type Pin = Parameters<typeof imageName>[0];
/** The image a kind of pin is drawn with, as the map finds it: by name. */
const pin = (kind: Pin, picked = false) =>
  images.get(imageName(kind, picked)) as NonNullable<ReturnType<typeof images.get>>;

/** A pixel's red, green, blue and alpha. */
const pixel = (image: ReturnType<typeof pin>, x: number, y: number): number[] => {
  const at = (y * image.width + x) * 4;
  return Array.from(image.data.subarray(at, at + 4));
};

describe("the pin images", { tags: ["smoke"] }, () => {
  test("each kind, selected or not, by name", () => {
    expect([...images.keys()]).toEqual([
      "pin-known",
      "pin-known-picked",
      "pin-moved",
      "pin-moved-picked",
      "pin-guess",
      "pin-guess-picked",
    ]);
    expect(imageName("moved", true)).toBe("pin-moved-picked");
  });

  test("a best guess: a hollow disc in a dashed amber ring", () => {
    const image = pin("guess");
    const mid = image.width / 2;
    // The middle is the background; round the ring, some slices are left out.
    expect(pixel(image, mid, mid)).toEqual([240, 241, 242, 255]);
    const ring = Array.from({ length: 64 }, (_, k) => {
      const a = (k / 64) * 2 * Math.PI;
      const r = 6 * PIXEL_RATIO;
      return (
        pixel(image, Math.floor(mid + r * Math.cos(a)), Math.floor(mid + r * Math.sin(a)))[3] ?? 0
      );
    });
    expect(ring.some((alpha) => alpha === 0)).toBe(true);
    expect(ring.some((alpha) => alpha > 200)).toBe(true);
  });

  test("a known pin: an ink disc in a teal ring, clear outside", () => {
    const image = pin("known");
    expect(image.width).toBe(18 * PIXEL_RATIO);
    expect(image.data).toHaveLength(image.width * image.height * 4);
    const middle = image.width / 2;
    expect(pixel(image, middle, middle)).toEqual(INK);
    // The ring, a pixel inside its outer edge.
    expect(pixel(image, middle, middle - 7 * PIXEL_RATIO + 1)).toEqual(TEAL);
    expect(pixel(image, 0, 0)).toEqual([0, 0, 0, 0]);
  });

  test("a move ringed in blue; a selected pin teal and larger", () => {
    const moved = pin("moved");
    const middle = moved.width / 2;
    expect(pixel(moved, middle, middle - 7 * PIXEL_RATIO + 1)).toEqual(BLUE);
    const picked = pin("known", true);
    expect(picked.width).toBe(22 * PIXEL_RATIO);
    expect(pixel(picked, picked.width / 2, picked.width / 2)).toEqual(TEAL);
  });
});
