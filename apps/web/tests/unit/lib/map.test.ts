// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The site's own world map: pins projected onto it, views fitted around pins, and each country's
// outline drawn for a view, simplified to its scale, with the visited parts apart.
import { describe, expect, test } from "vitest";
import {
  countryPaths,
  fit,
  project,
  regionPaths,
  WORLD,
  WORLD_H,
  WORLD_W,
} from "../../../src/lib/map";
import regions from "../../../src/assets/map/regions.json";

describe("the world map", { tags: ["sanity"] }, () => {
  test("projects the date line to the edges and the north above the south", () => {
    expect(project([0, -180])[0]).toBe(0);
    expect(project([0, 180])[0]).toBe(WORLD_W);
    expect(project([60, 0])[1]).toBeLessThan(project([-60, 0])[1]);
    expect(project([90, 0])[1]).toBe(project([84, 0])[1]);
    expect(WORLD).toEqual([0, 0, WORLD_W, WORLD_H]);
  });

  test("a map with no pins to fit shows the whole world, never a view of no numbers", () => {
    expect(fit([])).toEqual(WORLD);
    expect(fit([], 1, 100)).toEqual(WORLD);
  });

  test("fits a view around pins, wide pins or tall ones, at least its smallest size", () => {
    const [, , w, h] = fit([[41.9, 12.5]]);
    expect([w, h]).toEqual([40, 20]);
    const wide = fit([
      [0, -60],
      [0, 60],
    ]);
    expect(wide[2] / wide[3]).toBeCloseTo(2);
    const tall = fit([
      [60, 0],
      [-60, 0],
    ]);
    expect(tall[2] / tall[3]).toBeCloseTo(2);
    expect(tall[3]).toBeGreaterThan(wide[3]);
  });

  test("draws every country on the world, marking the visited one", () => {
    const paths = countryPaths(WORLD, 1200, new Map([["United States", [[40, -100]]]]));
    expect(paths.length).toBeGreaterThan(150);
    expect(paths.filter((p) => p.visited).map((p) => p.name)).toEqual(["United States of America"]);
    expect(paths[0]?.d).toMatch(/^M[\d.]+ [\d.]+L.*Z$/);
  });

  test("a close view leaves out what it can't see and keeps more detail", () => {
    const italy = fit([[41.9, 12.5]], 2, 100);
    const close = countryPaths(italy, 1200, new Map());
    expect(close.length).toBeLessThan(100);
    expect(close.find((p) => p.name === "Italy")?.d).toMatch(/\.\d{2} /);
    const tiny = countryPaths([500, 200, 3, 1.5], 1200, new Map());
    expect(tiny.length).toBeGreaterThan(0);
    expect(tiny.every((p) => /\.\d{3} /.test(p.d))).toBe(true);
  });

  test("shades the regions with photos, deeper with more, and a coastal town's too", () => {
    const shades = regionPaths(WORLD, 1200, [
      { pin: [37.1, -113.6], photos: 200 }, // St. George, Utah
      { pin: [36.17, -115.14], photos: 2 }, // Las Vegas, Nevada
      { pin: [21.16, -86.85], photos: 20 }, // Cancún, on Quintana Roo's coast
      { pin: [21.31, -157.86], photos: 3 }, // Honolulu, just off Hawaii's simplified shore
      { pin: [0, -140], photos: 5 }, // the open Pacific
    ]);
    const by = new Map(shades.map((r) => [r.name, r]));
    expect([...by.keys()].toSorted()).toEqual(["Hawaii", "Nevada", "Quintana Roo", "Utah"]);
    expect(by.get("Utah")?.level).toBe(3);
    expect(by.get("Nevada")?.level).toBe(1);
    expect(by.get("Utah")?.d).toMatch(/^M[\d.]+ [\d.]+L.*Z$/);
    // With no more than one photo anywhere, every region takes the deepest shade.
    const one = regionPaths(WORLD, 1200, [{ pin: [37.1, -113.6], photos: 1 }]);
    expect(one.map((r) => [r.name, r.level])).toEqual([["Utah", 3]]);
  });

  test("every region has a name of its own, never the source data's placeholder for one", () => {
    const odd = regions.map((r) => r.n).filter((n) => /[?+]|^[A-Z]{3}\b/.test(n));
    expect(odd).toEqual([]);
    expect(regions.filter((r) => r.n === "Antarctica")).toHaveLength(1);
  });

  test("a region off the view is not drawn, and one in it leaves out its parts too small to see", () => {
    const spots = [
      { pin: [37.1, -113.6], photos: 200 }, // St. George, Utah
      { pin: [21.31, -157.86], photos: 3 }, // Honolulu, Hawaii
    ] as const;
    const utah = fit([[37.1, -113.6]]);
    expect(regionPaths(utah, 600, spots).map((r) => [r.name, r.level])).toEqual([["Utah", 3]]);
    // Hawaii's islands: every one drawn close in, only the big ones on a map of the world.
    const rings = (view: Parameters<typeof regionPaths>[0], px: number): number =>
      regionPaths(view, px, spots)
        .find((r) => r.name === "Hawaii")
        ?.d.split("M").length ?? 0;
    expect(rings(fit([[21.31, -157.86]], 2, 30), 1200)).toBeGreaterThan(rings(WORLD, 300));
    expect(rings(WORLD, 300)).toBeGreaterThan(0);
  });
});
