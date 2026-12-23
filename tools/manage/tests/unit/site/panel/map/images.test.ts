// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The pins as images: drawn pixel by pixel, a solid disc for a known place, a hollow dashed ring
// for an estimate, a blue ring for a move not saved, larger and teal when selected.
import { describe, expect, test } from "vitest";
import {
  imageName,
  PIN_KINDS,
  pinImage,
  pinImages,
  PIXEL_RATIO,
  rgbOf,
} from "../../../../../src/site/panel/map/images.ts";
import { LIGHT } from "../../../../../src/site/panel/map/style.ts";

/** A pixel's red, green, blue and alpha. */
const pixel = (image: ReturnType<typeof pinImage>, x: number, y: number): number[] => {
  const at = (y * image.width + x) * 4;
  return Array.from(image.data.subarray(at, at + 4));
};

describe("the pin images", { tags: ["smoke"] }, () => {
  test("each kind, selected or not, by name", () => {
    expect(PIN_KINDS).toEqual(["known", "estimated", "moved"]);
    expect(pinImages(LIGHT).map(([name]) => name)).toEqual([
      "pin-known",
      "pin-known-picked",
      "pin-estimated",
      "pin-estimated-picked",
      "pin-moved",
      "pin-moved-picked",
    ]);
    expect(imageName("moved", true)).toBe("pin-moved-picked");
    expect(rgbOf("#2f8c87")).toEqual([47, 140, 135]);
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

  test("an estimate is hollow and dashed; a move ringed in blue; a selected pin teal and larger", () => {
    const estimate = pinImage("estimated", false, LIGHT);
    const middle = estimate.width / 2;
    expect(pixel(estimate, middle, middle)[3]).toBeLessThan(80);
    const ring = Array.from({ length: 64 }, (_, i) => {
      const turn = (i / 64) * 2 * Math.PI;
      const r = 6 * PIXEL_RATIO;
      return pixel(
        estimate,
        Math.floor(middle + Math.cos(turn) * r),
        Math.floor(middle + Math.sin(turn) * r),
      )[3] as number;
    });
    // Around the ring, dashes and gaps.
    expect(ring.some((a) => a === 255)).toBe(true);
    expect(ring.some((a) => a < 80)).toBe(true);
    const moved = pinImage("moved", false, LIGHT);
    expect(pixel(moved, middle, middle - 7 * PIXEL_RATIO + 1)).toEqual([...rgbOf(LIGHT.blue), 255]);
    const picked = pinImage("known", true, LIGHT);
    expect(picked.width).toBe(22 * PIXEL_RATIO);
    expect(pixel(picked, picked.width / 2, picked.width / 2)).toEqual([...rgbOf(LIGHT.teal), 255]);
  });
});
