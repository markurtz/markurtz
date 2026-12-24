// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Fill places and Fill in: what the fixer would set on the pictures asked, worked out against the
// whole album, given back a picture at a time with the reasons; nothing written.
import { afterAll, describe, expect, test } from "vitest";
import { fill } from "../../../../src/app/places/fill.ts";
import { NO_TRACK } from "../../../../src/app/places/track.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { readTrack } from "../../../../src/meta/timeline.ts";
import { ExifTool } from "../../../../src/shared/exiftool.ts";
import { CAMERA, picture, scratch, tagsOf } from "../../../helpers/media.ts";

const tool = new ExifTool();
const places = new Gazetteer(tool);

afterAll(() => tool.close());

const time = (t: string) => ({ "ExifIFD:DateTimeOriginal": t });
const ushuaia = {
  "GPS:GPSLatitude": 54.8,
  "GPS:GPSLatitudeRef": "S",
  "GPS:GPSLongitude": 68.3,
  "GPS:GPSLongitudeRef": "W",
};

describe("filling places and times", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("lends a neighbor's place to the pictures asked, with why, and writes nothing", async () => {
    const d = scratch();
    const placed = await picture(d, "IMG_0100.jpg", {
      ...CAMERA,
      ...time("2024:12:24 08:00:00"),
      ...ushuaia,
    });
    const near = await picture(d, "IMG_0101.jpg", { ...CAMERA, ...time("2024:12:24 08:05:00") });
    const far = await picture(d, "far.jpg", time("2030:01:01 08:00:00"));
    const farther = await picture(d, "farther.jpg", time("2031:01:01 08:00:00"));
    const filled = await fill(tool, places, {
      kind: "places",
      targets: [[farther], [near], [far]],
      context: [placed],
      track: NO_TRACK,
    });
    expect(filled.suggestions).toEqual([
      {
        target: 1,
        set: expect.objectContaining({ lat: "-54.8", lon: "-68.3", town: "Ushuaia" }),
        was: expect.objectContaining({ lat: "" }),
        reasons: [expect.stringContaining("IMG_0100.jpg")],
        // Lent by a neighbor: a guess, not sure.
        notes: [{ reason: expect.stringContaining("IMG_0100.jpg"), facts: ["place"] }],
      },
    ]);
    expect(filled.gaps).toEqual([0, 2]);
    expect(filled.conflicts).toEqual([]);
    // Nothing written.
    expect(tagsOf(near, "-GPSLatitude")).not.toHaveProperty("GPS:GPSLatitude");
  });

  test("lends a place set by hand and not written yet, as if the file had it", async () => {
    const d = scratch();
    const handPlaced = await picture(d, "IMG_0200.jpg", {
      ...CAMERA,
      ...time("2024:12:24 08:00:00"),
    });
    const near = await picture(d, "IMG_0201.jpg", { ...CAMERA, ...time("2024:12:24 08:05:00") });
    const filled = await fill(tool, places, {
      kind: "places",
      targets: [[near]],
      context: [handPlaced],
      track: NO_TRACK,
      known: [
        {
          file: handPlaced,
          set: { lat: "-54.8", lon: "-68.3", town: "Ushuaia", alt: "not a place" },
        },
        { file: near, set: { zone: "" } },
      ],
    });
    expect(filled.suggestions).toEqual([
      expect.objectContaining({
        target: 0,
        set: expect.objectContaining({ lat: "-54.8", lon: "-68.3" }),
      }),
    ]);
  });

  test("Fill in takes the zone and time too, from the Timeline file", async () => {
    const d = scratch();
    const zoneless = await picture(d, "z.jpg", time("2024:12:24 10:30:00"));
    const track = readTrack(
      JSON.stringify({
        semanticSegments: [
          {
            startTime: "2024-12-24T10:00:00.000-03:00",
            endTime: "2024-12-24T11:00:00.000-03:00",
            startTimeTimezoneUtcOffsetMinutes: -180,
            visit: { topCandidate: { placeLocation: { latLng: "-54.8°, -68.3°" } } },
          },
        ],
      }),
      "Timeline.json",
    );
    const all = await fill(tool, places, {
      kind: "all",
      targets: [[zoneless]],
      context: [],
      track,
    });
    // The phone's own zone that day, and the place it stayed from 10 to 11.
    expect(all.suggestions[0]?.set).toMatchObject({ zone: "-03:00", lat: "-54.8" });
    expect(all.rounds).toBeGreaterThan(0);
    // Places only leaves the zone.
    const placesOnly = await fill(tool, places, {
      kind: "places",
      targets: [[zoneless]],
      context: [],
      track,
    });
    expect(placesOnly.suggestions.every((x) => !("zone" in x.set))).toBe(true);
  });
});
