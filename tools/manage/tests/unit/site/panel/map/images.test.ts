// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The pins as images: drawn pixel by pixel, a solid disc for a known place, a blue ring for a
// move not saved, larger and teal when selected.
import { describe, expect, test } from "vitest";
import {
  imageName,
  pinImage,
  pinImages,
  PIXEL_RATIO,
  rgbOf,
} from "../../../../../src/site/panel/map/images.ts";
import { LIGHT } from "../../../../../src/site/panel/map/style.ts";

const PIN_KINDS = ["known", "moved", "guess"];

/** A pixel's red, green, blue and alpha. */
const pixel = (image: ReturnType<typeof pinImage>, x: number, y: number): number[] => {
  const at = (y * image.width + x) * 4;
  return Array.from(image.data.subarray(at, at + 4));
};

describe("the pin images", { tags: ["smoke"] }, () => {
  test("each kind, selected or not, by name", () => {
    expect(PIN_KINDS).toEqual(["known", "moved", "guess"]);
    expect(pinImages(LIGHT).map(([name]) => name)).toEqual([
      "pin-known",
      "pin-known-picked",
      "pin-moved",
      "pin-moved-picked",
      "pin-guess",
      "pin-guess-picked",
    ]);
    expect(imageName("moved", true)).toBe("pin-moved-picked");
    expect(rgbOf("#2f8c87")).toEqual([47, 140, 135]);
  });

  test("a best guess: a hollow disc in a dashed amber ring", () => {
    const image = pinImage("guess", false, LIGHT);
    const at = (x: number, y: number) => {
      const i = (y * image.width + x) * 4;
      return Array.from(image.data.slice(i, i + 4));
    };
    const mid = image.width / 2;
    // The middle is the background; round the ring, some slices are left out.
    expect(at(mid, mid).slice(0, 3)).toEqual(rgbOf(LIGHT.bg));
    const ring = Array.from({ length: 64 }, (_, k) => {
      const a = (k / 64) * 2 * Math.PI;
      const r = 6 * PIXEL_RATIO;
      return at(Math.floor(mid + r * Math.cos(a)), Math.floor(mid + r * Math.sin(a)))[3] ?? 0;
    });
    expect(ring.some((alpha) => alpha === 0)).toBe(true);
    expect(ring.some((alpha) => alpha > 200)).toBe(true);
  });

  test("a known pin: an ink disc in a teal ring, clear outside", () => {
    const image = pinImage("known", false, LIGHT);
    expect(image.width).toBe(18 * PIXEL_RATIO);
    expect(image.data).toHaveLength(image.width * image.height * 4);
    const middle = image.width / 2;
    expect(pixel(image, middle, middle)).toEqual([...rgbOf(LIGHT.ink), 255]);
    // The ring, a pixel inside its outer edge.
    expect(pixel(image, middle, middle - 7 * PIXEL_RATIO + 1)).toEqual([...rgbOf(LIGHT.teal), 255]);
    expect(pixel(image, 0, 0)).toEqual([0, 0, 0, 0]);
  });

  test("a move ringed in blue; a selected pin teal and larger", () => {
    const moved = pinImage("moved", false, LIGHT);
    const middle = moved.width / 2;
    expect(pixel(moved, middle, middle - 7 * PIXEL_RATIO + 1)).toEqual([...rgbOf(LIGHT.blue), 255]);
    const picked = pinImage("known", true, LIGHT);
    expect(picked.width).toBe(22 * PIXEL_RATIO);
    expect(pixel(picked, picked.width / 2, picked.width / 2)).toEqual([...rgbOf(LIGHT.teal), 255]);
  });
});
