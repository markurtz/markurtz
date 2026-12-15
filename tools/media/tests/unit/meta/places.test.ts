// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Tracks, distances, neighbors, and towns from exiftool's own database.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import {
  fromNeighbors,
  Gazetteer,
  meters,
  NEAR_DEFAULT,
  parseGpx,
  parseNear,
  trackAt,
} from "../../../src/meta/places.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import { FIXTURES } from "../../helpers/media.ts";

const T0 = Date.UTC(2024, 11, 24, 13);
const MIN = 60_000;
const track = parseGpx(readFileSync(join(FIXTURES, "track.gpx"), "utf8"));

describe("places", { tags: ["sanity"] }, () => {
  test("reads a GPX track's timed points", () => {
    expect(track).toHaveLength(4);
    expect(track[0]).toEqual({ lat: -54.807, lon: -68.307, at: T0 });
    expect(
      parseGpx(
        '<trkpt lat="1" lon="2"></trkpt><trkpt lat="1"><time>2024-01-01T00:00:00Z</time></trkpt>',
      ),
    ).toEqual([]);
  });

  test("where the track was, between points and a little past its ends", () => {
    expect(trackAt(track, T0 + 10 * MIN)).toEqual({ lat: -54.8075, lon: -68.3055 });
    expect(trackAt(track, T0 - 20 * MIN)).toEqual(track[0]);
    expect(trackAt(track, T0 - 40 * MIN)).toBeUndefined();
    expect(trackAt(track, T0 + 80 * MIN)).toEqual(track[3]);
    expect(trackAt(track, T0 + 100 * MIN)).toBeUndefined();
    expect(trackAt([], T0)).toBeUndefined();
    const a = { lat: -54.807, lon: -68.307, at: T0 };
    const b = { lat: -54.808, lon: -68.304, at: T0 + 90 * MIN };
    expect(trackAt([a, b], T0 + 45 * MIN)).toBeUndefined();
    expect(trackAt([a, { ...a }, { ...b, at: T0 + MIN }], T0)).toEqual(a);
  });

  test("distances and --near", () => {
    expect(Math.round(meters({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }))).toBe(111_195);
    expect(parseNear("30m,2km")).toEqual(NEAR_DEFAULT);
    expect(parseNear("1h,500m")).toEqual({ ms: 60 * MIN, meters: 500 });
    expect(parseNear("30m")).toBeUndefined();
    expect(parseNear("-5m,1km")).toBeUndefined();
  });

  test("neighbors lend a place between them, or the nearer one's", () => {
    const a = { lat: -54.8, lon: -68.3, at: T0, name: "a.jpg" };
    const b = { lat: -54.802, lon: -68.3, at: T0 + 20 * MIN, name: "b.jpg" };
    const far = { lat: -55.5, lon: -68.3, at: T0 + 20 * MIN, name: "far.jpg" };
    expect(fromNeighbors(T0 + 5 * MIN, [a, b], NEAR_DEFAULT)).toEqual({
      lat: -54.8005,
      lon: -68.3,
      reason: "between a.jpg (5 min before) and b.jpg (15 min after)",
    });
    expect(fromNeighbors(T0 + 5 * MIN, [a, far], NEAR_DEFAULT)?.reason).toBe(
      "from a.jpg, 5 min before",
    );
    expect(fromNeighbors(T0 + 15 * MIN, [a, far], NEAR_DEFAULT)?.reason).toBe(
      "from far.jpg, 5 min after",
    );
    expect(fromNeighbors(T0 - 5 * MIN, [a], NEAR_DEFAULT)?.reason).toBe("from a.jpg, 5 min after");
    expect(fromNeighbors(T0 + 60 * MIN, [a], NEAR_DEFAULT)).toBeUndefined();
  });

  describe("towns", () => {
    const tool = new ExifTool();
    afterAll(() => tool.close());

    test("the nearest town to a point, and a town by name", async () => {
      const g = new Gazetteer(tool);
      const near = await g.nearest({ lat: -54.8, lon: -68.3 });
      expect(near).toMatchObject({
        town: "Ushuaia",
        state: "Tierra del Fuego",
        country: "Argentina",
        countryCode: "AR",
        timeZone: "America/Argentina/Ushuaia",
      });
      expect(near?.km).toBeLessThan(5);
      expect(await g.nearest({ lat: -54.8, lon: -68.3 })).toBe(near);
      const named = await g.named("Ushuaia");
      expect(named?.at).toEqual({ lat: -54.8108, lon: -68.3161 });
      expect(named?.km).toBeUndefined();
      expect(await g.named("Nowhereville")).toBeUndefined();
    });
  });
});
