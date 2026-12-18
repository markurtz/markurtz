// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Reading files as the app does, with its own exiftool: a track, and originals with their sidecar.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readTracks } from "../../src/meta/fix.ts";
import { showFiles } from "../../src/meta/show.ts";
import { FIXTURES, picture, raw, sidecar, scratch } from "../helpers/media.ts";

describe("reading files", { tags: ["sanity"] }, () => {
  test("reads a track, and shows an original with its sidecar", async () => {
    const d = scratch();
    const t = {
      "ExifIFD:DateTimeOriginal": "2024:12:24 10:05:00",
      "ExifIFD:SubSecTimeOriginal": "25",
    };
    raw(d, "IMG_0001.CR3", t);
    sidecar(d, "IMG_0001.xmp");
    await picture(d, "IMG_0001.jpg", t);
    expect(readTracks([join(FIXTURES, "track.gpx")]).points.length).toBeGreaterThan(0);
    const shown = await showFiles([join(d, "IMG_0001.CR3")]);
    expect(shown.files[0]?.["sidecar"]).toBe(join(d, "IMG_0001.xmp"));
  });
});
