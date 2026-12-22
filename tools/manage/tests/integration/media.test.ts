// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Reading files as the app does, with its own exiftool: a track, and originals with their sidecar.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Gazetteer } from "../../src/meta/places.ts";
import { readTrack } from "../../src/meta/timeline.ts";
import { ExifTool } from "../../src/shared/exiftool.ts";
import { readFolder } from "../../src/sync/read.ts";
import { FIXTURES, picture, raw, sidecar, scratch } from "../helpers/media.ts";

describe("reading files", { tags: ["sanity"] }, () => {
  test("reads a track, and an original with its sidecar and export as one picture", async () => {
    const d = scratch();
    const t = {
      "ExifIFD:DateTimeOriginal": "2024:12:24 10:05:00",
      "ExifIFD:SubSecTimeOriginal": "25",
    };
    raw(d, "IMG_0001.CR3", t);
    sidecar(d, "IMG_0001.xmp");
    await picture(d, "IMG_0001.jpg", t);
    const gpx = join(FIXTURES, "track.gpx");
    expect(readTrack(readFileSync(gpx, "utf8"), gpx).points.length).toBeGreaterThan(0);
    const tool = new ExifTool("exiftool");
    try {
      const read = await readFolder({ tool, places: new Gazetteer(tool) }, [
        join(d, "IMG_0001.CR3"),
        join(d, "IMG_0001.xmp"),
        join(d, "IMG_0001.jpg"),
      ]);
      expect(read.kept).toEqual([]);
      expect(read.uploads.map((u) => u.kind)).toEqual(["image"]);
    } finally {
      await tool.close();
    }
  });
});
