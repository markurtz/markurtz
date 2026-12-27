// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Timeline files' cache: read once, kept on disk by size and time, read again only once the
// file changes; a file that isn't there or isn't a track is said plainly.
import { existsSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Tracks } from "../../../../src/app/places/track.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { FIXTURES, scratch } from "../../../helpers/media.ts";

const NO_TRACK = { points: [], zones: [] };

/** A small on-device Timeline export: one visit with its offset. */
const timeline = (lat: number) =>
  JSON.stringify({
    semanticSegments: [
      {
        startTime: "2024-12-24T10:00:00.000-03:00",
        endTime: "2024-12-24T11:00:00.000-03:00",
        startTimeTimezoneUtcOffsetMinutes: -180,
        visit: { topCandidate: { placeLocation: { latLng: `${lat}°, -68.3°` } } },
      },
    ],
  });

describe("the Timeline cache", { tags: ["smoke"] }, () => {
  test("reads a file once, keeps it on disk, and reads it again once it changes", async () => {
    const d = scratch();
    const file = join(d, "Timeline.json");
    writeFileSync(file, timeline(-54.8));
    const cache = join(d, "tracks");
    const tracks = new Tracks(cache);
    expect(tracks.ready(file)).toBe(false);
    // Asked twice at once, the file is read once, and both are given the same track.
    const both = [tracks.one(file), tracks.one(file)];
    expect(tracks.reading(file)).toBe(true);
    const [first, same] = await Promise.all(both);
    expect(same).toBe(first);
    expect(tracks.reading(file)).toBe(false);
    if (!first) throw new Error("no track");
    expect(first.points[0]).toMatchObject({ lat: -54.8, lon: -68.3 });
    expect(first.zones).toEqual([expect.objectContaining({ minutes: -180 })]);
    expect(tracks.ready(file)).toBe(true);
    expect(await tracks.one(file)).toBe(first);
    expect(readdirSync(cache)).toHaveLength(1);

    // A second launch reads the kept copy, not the file.
    const again = new Tracks(cache);
    expect(await again.one(file)).toEqual(first);

    // The file changes: read afresh.
    writeFileSync(file, timeline(-55));
    utimesSync(file, new Date(2030, 0, 1), new Date(2030, 0, 1));
    expect(again.ready(file)).toBe(false);
    expect((await again.one(file)).points[0]?.lat).toBe(-55);
  });

  test("joins several files, and none is no track", async () => {
    const d = scratch();
    const file = join(d, "Timeline.json");
    writeFileSync(file, timeline(-54.8));
    const tracks = new Tracks(join(d, "tracks"));
    expect(await tracks.readable([])).toEqual({ track: NO_TRACK, unread: [] });
    const both = await tracks.readable([file, join(FIXTURES, "track.gpx")]);
    expect(both.track.points.length).toBeGreaterThan(4);
    // One that doesn't read is named and leaves the rest; with none that reads, there is no track.
    const gone = join(d, "gone.json");
    const some = await tracks.readable([gone, file]);
    expect(some.track.points).toHaveLength(2);
    expect(some.unread).toEqual([
      { file: gone, problem: expect.stringMatching(/is its drive connected/) },
    ]);
    expect(await tracks.readable([gone])).toEqual({ track: NO_TRACK, unread: some.unread });
  });

  test("a read begun before the file changed isn't given for the file as it is now", async () => {
    const d = scratch();
    const file = join(d, "Timeline.json");
    writeFileSync(file, timeline(-54.8));
    const tracks = new Tracks(join(d, "tracks"));
    const first = tracks.one(file);
    writeFileSync(file, timeline(-55));
    utimesSync(file, new Date(2030, 0, 1), new Date(2030, 0, 1));
    const second = tracks.one(file);
    expect((await second).points[0]?.lat).toBe(-55);
    await first;
    expect(tracks.reading(file)).toBe(false);
    expect((await tracks.one(file)).points[0]?.lat).toBe(-55);
  });

  test("says when a file is missing or no track, and lives without a cache it can't write", async () => {
    const d = scratch();
    // The cache's folder is a file: nothing is kept, but the track still reads.
    const blocked = join(d, "blocked");
    writeFileSync(blocked, "");
    const tracks = new Tracks(blocked);
    expect((await tracks.one(join(FIXTURES, "track.gpx"))).points).toHaveLength(4);
    await expect(tracks.one(join(d, "gone.json"))).rejects.toThrow(/is its drive connected/);
    expect(tracks.ready(join(d, "gone.json"))).toBe(false);
    const bad = join(d, "bad.json");
    writeFileSync(bad, "not a track");
    await expect(tracks.one(bad)).rejects.toThrow(InputError);
    expect(existsSync(join(d, "tracks"))).toBe(false);
  });

  test("says plainly when a file is too large to read at once", async () => {
    const d = scratch();
    const file = join(d, "Timeline.json");
    writeFileSync(file, timeline(-54.8));
    await expect(new Tracks(join(d, "tracks"), 10).one(file)).rejects.toThrow(
      /is 0 MB, more than the 0 MB this app can read at once/,
    );
  });
});
