// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Set place on a day of pictures, then Save originals: a camera's own GPS point stays in its file,
// which only takes the town's names; a picture with no point takes the town's.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import { planEdits, writeEdits } from "../../../../../src/meta/edit.ts";
import { withExifTool } from "../../../../../src/shared/run.ts";
import { placeEdits, spotOf } from "../../../../../src/site/panel/places/model.ts";
import { picture, scratch, tagsOf } from "../../../../helpers/media.ts";

/** A picture of the workspace for a file, its own facts as its file has them. */
const shown = (file: string, own: Record<string, unknown>): Picture =>
  ({
    id: file,
    where: "local",
    facts: own,
    stack: { files: [{ file, name: file.split("/").at(-1) }], facts: own },
  }) as unknown as Picture;

const GPS = (file: string) => tagsOf(file, "-n", "-GPS:GPSLatitude", "-GPS:GPSLongitude");

describe(
  "a day's place written into the originals",
  { tags: ["regression"], timeout: 60_000 },
  () => {
    test("keeps the camera's own GPS and names its town; a picture with none takes the town's", async () => {
      const d = scratch();
      const phone = await picture(d, "IMG_0101.jpg", {
        "GPS:GPSLatitude": 64.81,
        "GPS:GPSLatitudeRef": "S",
        "GPS:GPSLongitude": 62.86,
        "GPS:GPSLongitudeRef": "W",
      });
      const camera = await picture(d, "IMG_5201.jpg");
      const town = { lat: -64.84, lon: -63.51, town: "Port Lockroy", country: "Antarctica" };
      const edits = placeEdits(
        [spotOf(shown(phone, { lat: -64.81, lon: -62.86 })), spotOf(shown(camera, {}))],
        town,
      ).map((h) => h.edit);
      await withExifTool(async (tool) => {
        // The panel's edits, as the server reads them when Save edits asks.
        const asked = edits as unknown as Parameters<typeof planEdits>[1];
        const done = await writeEdits(tool, await planEdits(tool, asked));
        expect(done.failed).toEqual([]);
      });
      expect(GPS(phone)).toMatchObject({ "GPS:GPSLatitude": 64.81, "GPS:GPSLongitude": 62.86 });
      expect(tagsOf(phone, "-XMP-photoshop:City")["XMP-photoshop:City"]).toBe("Port Lockroy");
      expect(GPS(camera)).toMatchObject({ "GPS:GPSLatitude": 64.84, "GPS:GPSLongitude": 63.51 });
    });
  },
);
