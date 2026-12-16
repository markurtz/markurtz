// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reading a folder for sync: its pictures with their facts (an export's, with its RAW's and the
 * RAW's Lightroom sidecar's where the export lacks them, so a rating set in Lightroom counts),
 * their fingerprints and exposure, and a line for each file that doesn't go up.
 *
 * @module
 */

import { basename } from "node:path";
import { merged, readFiles, shown } from "../meta/engine.ts";
import type { Row } from "../meta/facts.ts";
import { pairUp } from "../meta/pairs.ts";
import type { Gazetteer } from "../meta/places.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import type { Picture } from "./record.ts";

/** The tags sync reads besides meta's: the pixels' fingerprint and the exposure. */
const SYNC_TAGS = [
  "-api",
  "ImageHashType=SHA256",
  "-ImageDataHash",
  "-ExifIFD:FocalLength",
  "-ExifIFD:FNumber",
  "-ExifIFD:ExposureTime",
  "-ExifIFD:ISO",
];

/** A folder's pictures, and why each other file stays. */
export interface Folder {
  readonly pictures: Picture[];
  /** One line for each file that doesn't go up, naming it and why. */
  readonly kept: string[];
}

/** A number exiftool gave, or nothing. */
const num = (row: Row | undefined, tag: string): number | undefined => {
  const v = Number(row?.[tag]);
  return v > 0 ? v : undefined;
};

/**
 * Reads the pictures among some files.
 *
 * @param tool The run's exiftool.
 * @param files The files, sidecars and all.
 * @param places Where a town's center is found, for the map.
 */
export const readFolder = async (
  tool: ExifTool,
  files: readonly string[],
  places: Gazetteer,
): Promise<Folder> => {
  const { reads, skipped } = await readFiles(tool, files);
  const kept = skipped.map((f) => `${shown(f)}: not a picture, so it stays`);
  const units = pairUp(reads).units;
  const leaders = units.filter((u) => u.members[0]?.info.kind === "image");
  for (const u of units) {
    const lead = u.members[0];
    if (!lead || lead.info.kind === "image") continue;
    kept.push(
      lead.info.kind === "raw"
        ? `${shown(lead.info.file)}: a RAW file never goes up; export it from Lightroom`
        : `${shown(lead.info.file)}: sync sends pictures only so far, so it stays`,
    );
  }
  const pictureFiles = leaders.map((u) => (u.members[0] as (typeof u.members)[0]).info.file);
  const rows = new Map<string, Row>();
  for (let i = 0; i < pictureFiles.length; i += 200) {
    const batch = pictureFiles.slice(i, i + 200);
    // oxlint-disable-next-line no-await-in-loop -- one exiftool takes its commands in turn
    const got = await tool.json<Row>(["-n", "-G1", ...SYNC_TAGS, ...batch]);
    for (const row of got) rows.set(String(row["SourceFile"]), row);
  }

  const pictures: Picture[] = [];
  for (const u of leaders) {
    const lead = (u.members[0] as (typeof u.members)[0]).info;
    const row = rows.get(lead.file);
    const fingerprint = row?.["File:ImageDataHash"];
    if (typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint)) {
      kept.push(`${shown(lead.file)}: exiftool found no pixels to fingerprint, so it stays`);
      continue;
    }
    const facts = merged(u);
    // A town's center for the map: the town by name, else the one nearest the file's point.
    const town = facts.town
      ? // oxlint-disable-next-line no-await-in-loop -- the gazetteer asks exiftool, one at a time
        ((await places.named(
          [facts.town, facts.countryCode ?? facts.country].filter(Boolean).join(","),
        )) ??
        (facts.lat === undefined || facts.lon === undefined
          ? undefined
          : // oxlint-disable-next-line no-await-in-loop -- the same exiftool
            await places.nearest({ lat: facts.lat, lon: facts.lon })))
      : undefined;
    pictures.push({
      file: lead.file,
      name: basename(lead.file),
      fingerprint,
      taken: facts.taken,
      // The run's select rule decides, once the item and its rule are known.
      passes: true,
      facts,
      info: lead,
      exposure: Object.fromEntries(
        Object.entries({
          focal: num(row, "ExifIFD:FocalLength"),
          aperture: num(row, "ExifIFD:FNumber"),
          seconds: num(row, "ExifIFD:ExposureTime"),
          iso: num(row, "ExifIFD:ISO"),
        }).filter(([, v]) => v !== undefined),
      ),
      ...(town?.at ? { pin: [town.at.lat, town.at.lon] as const } : {}),
    });
  }
  return { pictures, kept: kept.toSorted() };
};
