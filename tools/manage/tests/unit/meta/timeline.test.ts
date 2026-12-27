// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Tracks from GPX and the three shapes of Google Maps Timeline export.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { joinTracks, readTrack } from "../../../src/meta/timeline.ts";
import { FIXTURES } from "../../helpers/media.ts";

const at = (iso: string): number => Date.parse(iso);

const point = (latLng: unknown, minute: number) => ({
  point: latLng,
  time: `2024-12-24T13:0${minute}:00Z`,
});

describe("timeline", { tags: ["sanity"] }, () => {
  test("coordinates in every spelling, and none from what isn't one", () => {
    const track = readTrack(
      JSON.stringify({
        semanticSegments: [
          {
            startTime: "2024-12-24T13:00:00Z",
            endTime: "2024-12-24T14:00:00Z",
            timelinePath: [
              point("-54.8°, -68.3°", 1),
              point("geo:-54.9,-68.4", 2),
              point("north", 3),
              point(4, 4),
            ],
          },
        ],
      }),
      "Timeline.json",
    );
    expect(track.points.map(({ lat, lon }) => [lat, lon])).toEqual([
      [-54.8, -68.3],
      [-54.9, -68.4],
    ]);
  });

  test("GPX", () => {
    const track = readTrack(readFileSync(join(FIXTURES, "track.gpx"), "utf8"), "track.gpx");
    expect(track.points.length).toBeGreaterThan(1);
    expect(track.zones).toEqual([]);
  });

  test("the on-device Timeline.json: paths, visits, activities, raw positions and offsets", () => {
    const track = readTrack(
      JSON.stringify({
        semanticSegments: [
          {
            startTime: "2024-12-24T10:00:00.000-03:00",
            endTime: "2024-12-24T11:00:00.000-03:00",
            startTimeTimezoneUtcOffsetMinutes: -180,
            timelinePath: [
              { point: "-54.80°, -68.30°", time: "2024-12-24T10:10:00.000-03:00" },
              { point: "nowhere", time: "2024-12-24T10:20:00.000-03:00" },
            ],
          },
          {
            startTime: "2024-12-24T11:00:00.000-03:00",
            endTime: "2024-12-24T12:00:00.000-03:00",
            visit: { topCandidate: { placeLocation: { latLng: "-54.81°, -68.31°" } } },
          },
          {
            startTime: "2024-12-24T12:00:00.000-03:00",
            endTime: "2024-12-24T12:30:00.000-03:00",
            activity: { start: { latLng: "-54.81°, -68.31°" }, end: { latLng: "-54.9°, -68.4°" } },
          },
          { startTime: "not a time" },
        ],
        rawSignals: [
          { position: { LatLng: "-54.95°, -68.5°", timestamp: "2024-12-24T13:00:00.000-03:00" } },
          { wifiScan: {} },
        ],
      }),
      "Timeline.json",
    );
    expect(track.points.map((p) => p.at)).toEqual(
      [
        "2024-12-24T13:10:00Z",
        "2024-12-24T14:00:00Z",
        "2024-12-24T15:00:00Z",
        "2024-12-24T15:00:00Z",
        "2024-12-24T15:30:00Z",
        "2024-12-24T16:00:00Z",
      ].map(at),
    );
    // The first segment's offset is its field; the others' come from their start times.
    expect(track.zones.map((z) => z.minutes)).toEqual([-180, -180, -180]);
  });

  test("Takeout's Records.json and the iOS export", () => {
    const records = readTrack(
      JSON.stringify({
        locations: [
          { latitudeE7: -548000000, longitudeE7: -683000000, timestamp: "2019-01-01T10:00:00Z" },
          { latitudeE7: -548100000, longitudeE7: -683100000, timestampMs: "1546337400000" },
          { latitudeE7: "x", longitudeE7: 1, timestamp: "2019-01-01T10:00:00Z" },
          // A missing point is no point, never the one at 0, 0.
          { latitudeE7: null, longitudeE7: null, timestamp: "2019-01-01T10:00:00Z" },
          { latitudeE7: "", longitudeE7: "", timestamp: "2019-01-01T10:00:00Z" },
        ],
      }),
      "Records.json",
    );
    expect(records.points).toEqual([
      { lat: -54.8, lon: -68.3, at: at("2019-01-01T10:00:00Z") },
      { lat: -54.81, lon: -68.31, at: 1_546_337_400_000 },
    ]);
    const ios = readTrack(
      JSON.stringify([
        {
          startTime: "2024-12-24T10:00:00.000+01:00",
          endTime: "2024-12-24T11:00:00.000+01:00",
          activity: { start: "geo:52.37,4.89", end: "geo:52.09,5.12" },
          timelinePath: [
            { point: "geo:52.2,5.0", durationMinutesOffsetFromStartTime: "30" },
            // A point with no time of its own and no offset has no time: it is left out.
            { point: "geo:52.3,5.1", durationMinutesOffsetFromStartTime: null },
          ],
        },
        {
          startTime: "2024-12-24T11:00:00.000+01:00",
          endTime: "2024-12-24T12:00:00.000+01:00",
          visit: { topCandidate: { placeLocation: "geo:52.09,5.12" } },
        },
      ]),
      "location-history.json",
    );
    expect(ios.points.find((p) => p.lat === 52.2)?.at).toBe(at("2024-12-24T09:30:00Z"));
    expect(ios.zones.map((z) => z.minutes)).toEqual([60, 60]);
    expect(ios.points.some((p) => p.lat === 52.3)).toBe(false);
    // A segment timed in UTC keeps a zone of no minutes.
    const utc = readTrack(
      JSON.stringify([
        {
          startTime: "2024-12-24T10:00:00.000Z",
          endTime: "2024-12-24T11:00:00.000Z",
          visit: { topCandidate: { placeLocation: "geo:51.5,-0.1" } },
        },
      ]),
      "location-history.json",
    );
    expect(utc.zones.map((z) => z.minutes)).toEqual([0]);
    expect(joinTracks([records, ios]).points).toHaveLength(
      records.points.length + ios.points.length,
    );
  });

  test("anything else is refused", () => {
    expect(() => readTrack("{ not json", "x.json")).toThrow(/neither GPX nor/);
    expect(() => readTrack("{}", "empty.json")).toThrow(/no timed points/);
  });
});
