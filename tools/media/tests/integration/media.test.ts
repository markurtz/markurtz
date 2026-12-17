// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Fixing files as the app does, with its own exiftool: originals and exports together, a track,
// then a sheet out and back in.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { fixFiles, readTracks } from "../../src/meta/fix.ts";
import { makeSheet, planSheet, type SheetFormat } from "../../src/meta/sheet.ts";
import { writeEdits } from "../../src/meta/edit.ts";
import type { Job } from "../../src/shared/job.ts";
import { withExifTool } from "../../src/shared/run.ts";
import { showFiles } from "../../src/meta/show.ts";
import { FIXTURES, picture, raw, sidecar, scratch, tagsOf } from "../helpers/media.ts";

/** Plans a sheet and writes it, as the app's preview and write do. */
const applySheet = (text: string, format: SheetFormat, base: string, job: Job = {}) =>
  withExifTool(async (tool) => writeEdits(tool, await planSheet(tool, text, format, base), job));

describe("fixing files", { tags: ["sanity"] }, () => {
  test("fixes originals and exports together, then a sheet round trip", async () => {
    const d = scratch();
    const t = {
      "ExifIFD:DateTimeOriginal": "2024:12:24 10:05:00",
      "ExifIFD:SubSecTimeOriginal": "25",
    };
    raw(d, "IMG_0001.CR3", t);
    sidecar(d, "IMG_0001.xmp");
    await picture(d, "IMG_0001.jpg", t);
    expect(readTracks([join(FIXTURES, "track.gpx")]).points.length).toBeGreaterThan(0);
    const fixed = await fixFiles([d], { tracks: [join(FIXTURES, "track.gpx")], alt: "A penguin" });
    expect(fixed).toMatchObject({ files: 3, written: 2, failed: [] });
    expect(tagsOf(join(d, "IMG_0001.jpg"), "-XMP-photoshop:City", "-XMP-xmp:Rating")).toMatchObject(
      {
        "XMP-photoshop:City": "Ushuaia",
        "XMP-xmp:Rating": 4,
      },
    );

    const sheet = await makeSheet([d], {}, "csv", d);
    expect(sheet.text).toContain("IMG_0001.jpg,,2024-12-24 10:05:00.25,-03:00,Ushuaia");
    expect((await applySheet(sheet.text, "csv", d)).changes).toEqual([]);
    const shown = await showFiles([join(d, "IMG_0001.CR3")]);
    expect(shown.files[0]?.["sidecar"]).toBe(join(d, "IMG_0001.xmp"));
  });
});
