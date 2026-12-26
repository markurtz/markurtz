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
  fromNumbers,
  trackAt,
  type TrackPoint,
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
    // Either kind of quote; a point whose numbers aren't numbers is none.
    expect(
      parseGpx(
        "<trkpt lat='1.5' lon='-2.5'><time>2024-01-01T00:00:00Z</time></trkpt>" +
          '<trkpt lat="north" lon="2"><time>2024-01-01T00:01:00Z</time></trkpt>',
      ),
    ).toEqual([{ lat: 1.5, lon: -2.5, at: Date.UTC(2024, 0, 1) }]);
  });

  test("a track across the date line is followed the short way round", () => {
    const across = [
      { lat: 0, lon: 179, at: T0 },
      { lat: 0, lon: -179, at: T0 + 10 * MIN },
    ];
    expect(trackAt(across, T0 + 5 * MIN)).toEqual({ lat: 0, lon: 180 });
    expect(trackAt(across, T0 + 7.5 * MIN)).toEqual({ lat: 0, lon: -179.5 });
    const back = [
      { lat: 0, lon: -179, at: T0 },
      { lat: 0, lon: 179, at: T0 + 10 * MIN },
    ];
    expect(trackAt(back, T0 + 2.5 * MIN)).toEqual({ lat: 0, lon: -179.5 });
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
    // A Timeline visit, its start and end at one place hours apart, holds every time between.
    const visit = [
      { ...a, stay: T0 },
      { ...a, at: T0 + 180 * MIN, stay: T0 },
    ];
    expect(trackAt(visit, T0 + 90 * MIN)).toEqual({ lat: a.lat, lon: a.lon });
    // A logger's gap does not, however near its ends: it may have gone and come back.
    expect(trackAt([a, { ...a, at: T0 + 180 * MIN }], T0 + 90 * MIN)).toBeUndefined();
    // Nor do two visits' ends at one place.
    expect(
      trackAt(
        [visit[0] as TrackPoint, { ...a, at: T0 + 180 * MIN, stay: T0 + MIN }],
        T0 + 90 * MIN,
      ),
    ).toBeUndefined();
  });

  test("distances", () => {
    expect(Math.round(meters({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }))).toBe(111_195);
  });

  test("the same camera's nearest file numbers lend a place", () => {
    const a = { lat: -54.8, lon: -68.3, at: 100, name: "IMG_0100.CR3" };
    const b = { lat: -54.802, lon: -68.3, at: 104, name: "IMG_0104.CR3" };
    expect(fromNumbers(101, [a, b], NEAR_DEFAULT)).toEqual({
      lat: -54.8005,
      lon: -68.3,
      reason: "between IMG_0100.CR3 (1 file before) and IMG_0104.CR3 (3 files after)",
    });
    expect(fromNumbers(120, [a, b], NEAR_DEFAULT)).toBeUndefined();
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
