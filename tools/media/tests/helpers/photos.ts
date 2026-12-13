// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Fixture photos: JPEGs made with sharp and tagged with exiftool, as a camera and
// Lightroom would tag them, for the media helper's unit and integration tests.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import sharp from "sharp";

/** Runs exiftool and returns what it printed. */
export const exif = (args: string[]): string =>
  execFileSync("exiftool", args, { encoding: "utf8" });

/** Tags for a fixture: a full set, less any left out. */
export interface Fixture {
  readonly time?: string;
  readonly offset?: string;
  readonly lat?: number;
  readonly lon?: number;
  readonly lens?: boolean;
  /** Whether the camera recorded its settings (default yes). */
  readonly exposure?: boolean;
  /** Lightroom keywords, as lr:hierarchicalSubject paths. */
  readonly keywords?: readonly string[];
}

/** Writes a JPEG with EXIF to a folder. */
export const photo = async (
  dir: string,
  name: string,
  f: Fixture,
  width = 2600,
): Promise<string> => {
  const file = join(dir, name);
  await sharp({
    create: { width, height: Math.round(width / 1.5), channels: 3, background: "#2c7a78" },
  })
    .jpeg()
    .toFile(file);
  const args = ["-q", "-overwrite_original", "-Make=Sony", "-Model=ILCE-7M4"];
  if (f.exposure !== false)
    args.push("-FocalLength=35", "-FNumber=4", "-ExposureTime=0.002", "-ISO=200");
  if (f.lens !== false) args.push("-LensModel=FE 24-70mm F2.8 GM II");
  if (f.time) args.push(`-DateTimeOriginal=${f.time}`);
  if (f.offset) args.push(`-OffsetTimeOriginal=${f.offset}`);
  if (f.lat !== undefined && f.lon !== undefined)
    args.push(
      `-GPSLatitude=${f.lat}`,
      `-GPSLatitudeRef=${f.lat < 0 ? "S" : "N"}`,
      `-GPSLongitude=${f.lon}`,
      `-GPSLongitudeRef=${f.lon < 0 ? "W" : "E"}`,
    );
  for (const k of f.keywords ?? []) args.push(`-XMP-lr:HierarchicalSubject+=${k}`);
  exif([...args, file]);
  return file;
};
