// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reading a folder for sync: its pictures and films with their facts (an export's, with its RAW's
 * and the RAW's Lightroom sidecar's where the export lacks them, so a rating set in Lightroom
 * counts), their fingerprints and exposure; its PDFs with their page counts; any other file as a
 * download; and a line for each file that doesn't go up.
 *
 * Pictures and films are fingerprinted by their pixels, so new metadata never sends them again;
 * PDFs and downloads by the whole file.
 *
 * @module
 */

import { basename } from "node:path";
import { merged, readFiles, shown } from "../meta/engine.ts";
import { noFacts, type Read, type Row } from "../meta/facts.ts";
import { kindOf } from "../meta/files.ts";
import { pairUp, type Unit } from "../meta/pairs.ts";
import type { Gazetteer } from "../meta/places.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { bytesOf, fileHash, isJunk, typeOf } from "./make/file.ts";
import { probe as probeFilm, type Probe } from "./make/video.ts";
import type { Upload } from "./record.ts";

/** The tags sync reads besides meta's: the pixels' fingerprint, the exposure, a PDF's pages. */
const SYNC_TAGS = [
  "-api",
  "ImageHashType=SHA256",
  "-ImageDataHash",
  "-ExifIFD:FocalLength",
  "-ExifIFD:FNumber",
  "-ExifIFD:ExposureTime",
  "-ExifIFD:ISO",
  "-PDF:PageCount",
];

/** A folder's files that can go up, and why each other file stays. */
export interface Folder {
  readonly uploads: Upload[];
  /** One line for each file that doesn't go up, naming it and why. */
  readonly kept: string[];
}

/** A number exiftool gave, or nothing. */
const num = (row: Row | undefined, tag: string): number | undefined => {
  const v = Number(row?.[tag]);
  return v > 0 ? v : undefined;
};

/** How sync reads a folder: the run's exiftool, its gazetteer, and how it asks ffprobe. */
export interface Readers {
  readonly tool: ExifTool;
  readonly places: Gazetteer;
  readonly probe?: (file: string) => Promise<Probe>;
}

/** A unit's leader: the file that goes up. */
const leaderOf = (u: Unit): Read => u.members[0] as Read;

/**
 * Reads the files that can go up among some files.
 *
 * @param readers The run's exiftool and gazetteer.
 * @param files The files, sidecars and all.
 */
export const readFolder = async (
  { tool, places, probe = probeFilm }: Readers,
  files: readonly string[],
): Promise<Folder> => {
  const { reads, skipped } = await readFiles(tool, files);
  const kept: string[] = [];
  const downloads: string[] = [];
  for (const f of skipped)
    if (kindOf(f) !== "other") kept.push(`${shown(f)}: exiftool could not read it, so it stays`);
    else if (!isJunk(basename(f)))
      if (bytesOf(f)) downloads.push(f);
      else kept.push(`${shown(f)}: it is empty, so it stays`);
  // A PDF is never one picture with another file, whatever its name.
  const units: Unit[] = [
    ...pairUp(reads.filter((r) => r.info.kind !== "pdf")).units,
    ...reads.filter((r) => r.info.kind === "pdf").map((r) => ({ members: [r], why: [] })),
  ];
  const leaders = units.filter((u) => leaderOf(u).info.kind !== "raw");
  for (const u of units)
    if (leaderOf(u).info.kind === "raw")
      kept.push(
        `${shown(leaderOf(u).info.file)}: a RAW file never goes up; export it from Lightroom`,
      );
  const rows = new Map<string, Row>();
  const leaderFiles = leaders.map((u) => leaderOf(u).info.file);
  for (let i = 0; i < leaderFiles.length; i += 200) {
    const batch = leaderFiles.slice(i, i + 200);
    // oxlint-disable-next-line no-await-in-loop -- one exiftool takes its commands in turn
    const got = await tool.json<Row>(["-n", "-G1", ...SYNC_TAGS, ...batch]);
    for (const row of got) rows.set(String(row["SourceFile"]), row);
  }

  const uploads: Upload[] = [];
  for (const u of leaders) {
    const lead = leaderOf(u).info;
    const row = rows.get(lead.file);
    const facts = merged(u);
    const base = { file: lead.file, name: basename(lead.file), passes: true, facts, info: lead };
    if (lead.kind === "pdf") {
      const pages = num(row, "PDF:PageCount");
      if (!pages) {
        kept.push(`${shown(lead.file)}: exiftool found no pages in it, so it stays`);
        continue;
      }
      uploads.push({
        ...base,
        kind: "pdf",
        // oxlint-disable-next-line no-await-in-loop -- PDFs are few, and read in turn
        fingerprint: await fileHash(lead.file),
        exposure: {},
        pages,
        bytes: bytesOf(lead.file),
      });
      continue;
    }
    const fingerprint = row?.["File:ImageDataHash"];
    if (typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint)) {
      kept.push(`${shown(lead.file)}: exiftool found no pixels to fingerprint, so it stays`);
      continue;
    }
    let film: Probe | undefined;
    if (lead.kind === "video") {
      try {
        // oxlint-disable-next-line no-await-in-loop -- ffprobe is quick, and films are few
        film = await probe(lead.file);
      } catch (error) {
        kept.push(
          `${shown(lead.file)}: ffprobe could not read it (${(error as Error).message.split("\n")[0]}), so it stays`,
        );
        continue;
      }
      if (film.hdr) {
        kept.push(
          `${shown(lead.file)}: an HDR film's copies would look washed out; export an SDR copy (Rec. 709) to send`,
        );
        continue;
      }
    }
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
    uploads.push({
      ...base,
      kind: film ? "video" : "image",
      fingerprint,
      taken: facts.taken,
      exposure: Object.fromEntries(
        Object.entries({
          focal: num(row, "ExifIFD:FocalLength"),
          aperture: num(row, "ExifIFD:FNumber"),
          seconds: num(row, "ExifIFD:ExposureTime"),
          iso: num(row, "ExifIFD:ISO"),
        }).filter(([, v]) => v !== undefined),
      ),
      ...(film ? { probe: film } : {}),
      ...(town?.at ? { pin: [town.at.lat, town.at.lon] as const } : {}),
    });
  }
  for (const file of downloads)
    uploads.push({
      kind: "file",
      file,
      name: basename(file),
      // oxlint-disable-next-line no-await-in-loop -- downloads are few, and read in turn
      fingerprint: await fileHash(file),
      passes: true,
      facts: noFacts(),
      exposure: {},
      bytes: bytesOf(file),
      type: typeOf(file),
    });
  return { uploads, kept: kept.toSorted() };
};
