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

import { basename, extname } from "node:path";
import sharp from "sharp";
import { merged, readFiles } from "../meta/engine.ts";
import { noFacts, type Read, type Row } from "../meta/facts.ts";
import {
  exportOf,
  isTiff,
  kindOf,
  NEEDS_EXPORT,
  printOf,
  TIFF_NEEDS_EXPORT,
} from "../meta/files.ts";
import { pairUp, type Unit } from "../meta/pairs.ts";
import type { Gazetteer } from "../meta/places.ts";
import { askAll, type ExifTool } from "../shared/exiftool.ts";
import { checkStop, partOf, type Job } from "../shared/job.ts";
import { bytesOf, fileHash, isJunk, typeOf } from "./make/file.ts";
import { spaceOfProfile } from "./make/color.ts";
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
  return Number.isFinite(v) && v > 0 ? v : undefined;
};

/** How sync reads a folder: the run's exiftool, its gazetteer, and how it asks ffprobe. */
export interface Readers {
  readonly tool: ExifTool;
  readonly places: Gazetteer;
  readonly probe?: (file: string) => Promise<Probe>;
  /** A whole file's fingerprint, for PDFs and downloads; the app's answers from its cache. */
  readonly hash?: (file: string) => Promise<string>;
  /**
   * Whether a picture has an HDR gain map, and whether its colors are wider than sRGB: each a
   * read of the picture's pixels' header, which the app answers from its cache.
   */
  readonly hdr?: (file: string) => Promise<boolean>;
  readonly wide?: (file: string) => Promise<boolean>;
}

/** What one read of a picture's header says: an HDR gain map, and colors wider than Display P3. */
interface Header {
  readonly hdr: boolean;
  readonly wide: boolean;
}

/** Reads a picture's header once for both; a file sharp can't read has neither. */
const headerOf = async (file: string): Promise<Header> => {
  try {
    const m = await sharp(file).metadata();
    return {
      hdr: /^\.jpe?g$/i.test(extname(file)) && m.gainMap !== undefined,
      wide: spaceOfProfile(m.icc) === "wide",
    };
  } catch {
    return { hdr: false, wide: false };
  }
};

/**
 * Readers of a picture's HDR gain map and wide colors that share one read of its header: asked of
 * the same picture one after the other, as a folder's read does, the second costs nothing.
 */
export const headerReaders = (): Required<Pick<Readers, "hdr" | "wide">> => {
  let last: { file: string; read: Promise<Header> } | undefined;
  const once = (file: string): Promise<Header> => {
    if (last?.file !== file) last = { file, read: headerOf(file) };
    return last.read;
  };
  return {
    hdr: async (file) => (await once(file)).hdr,
    wide: async (file) => {
      const { wide } = await once(file);
      // Kept for the one picture only: asked again later, its file is read as it then is.
      if (last?.file === file) last = undefined;
      return wide;
    },
  };
};

/** A unit's leader: the file that goes up. */
const leaderOf = (u: Unit): Read => u.members[0] as Read;

/**
 * Reads the files that can go up among some files.
 *
 * @param readers The run's exiftool and gazetteer.
 * @param files The files, sidecars and all.
 * @param job Hears its progress in files, as its facts and then its fingerprints are read, and
 *   stops it between batches.
 */
export const readFolder = async (
  { tool, places, probe = probeFilm, hash = fileHash, ...given }: Readers,
  files: readonly string[],
  job: Job = {},
): Promise<Folder> => {
  const own = headerReaders();
  const hdr = given.hdr ?? own.hdr;
  const wide = given.wide ?? own.wide;
  // Two parts, each half of the bar whatever its own count: its facts, then its fingerprints.
  const half = (part: 0 | 1): Job => partOf(job, part * 50, 50, 100);
  const { reads, skipped } = await readFiles(tool, files, half(0));
  const kept: string[] = [];
  const downloads: string[] = [];
  const exports = reads.map((r) => r.info.file);
  for (const f of skipped)
    if (kindOf(f) === "source") {
      // Beside its export it goes with it, as the app shows: the export is what is sent.
      if (exportOf(f, exports) === undefined) kept.push(`${f}: ${NEEDS_EXPORT}, so it stays`);
    } else if (kindOf(f) !== "other") kept.push(`${f}: exiftool could not read it, so it stays`);
    else if (!isJunk(basename(f)))
      if (bytesOf(f)) downloads.push(f);
      else kept.push(`${f}: it is empty, so it stays`);
  // A PDF is never one picture with another file, whatever its name.
  const units: Unit[] = [
    ...pairUp(reads.filter((r) => r.info.kind !== "pdf")).units,
    ...reads.filter((r) => r.info.kind === "pdf").map((r) => ({ members: [r], why: [] })),
  ];
  const leaders = units.filter(
    (u) => leaderOf(u).info.kind !== "raw" && !isTiff(leaderOf(u).info.file),
  );
  for (const u of units)
    if (leaderOf(u).info.kind === "raw")
      kept.push(`${leaderOf(u).info.file}: a RAW file never goes up; export it from Lightroom`);
    else if (isTiff(leaderOf(u).info.file))
      kept.push(`${leaderOf(u).info.file}: a print file ${TIFF_NEEDS_EXPORT}, so it stays`);
  // A second export of one name (a.png beside a.jpg) is one picture with the first: it stays.
  for (const u of leaders)
    for (const m of u.members.slice(1))
      if (m.info.kind === "image" && !isTiff(m.info.file))
        kept.push(
          `${m.info.file}: it is one picture with ${basename(leaderOf(u).info.file)}, which goes up, so it stays`,
        );
  const leaderFiles = leaders.map((u) => leaderOf(u).info.file);
  const got = await askAll<Row>(
    tool,
    ["-n", "-G1", ...SYNC_TAGS],
    leaderFiles,
    half(1),
    "Fingerprinting pictures",
  );
  const rows = new Map(got.map((row) => [String(row["SourceFile"]), row]));

  const uploads: Upload[] = [];
  for (const u of leaders) {
    checkStop(job);
    const lead = leaderOf(u).info;
    const row = rows.get(lead.file);
    const facts = merged(u);
    const base = { file: lead.file, name: basename(lead.file), passes: true, facts, info: lead };
    if (lead.kind === "pdf") {
      const pages = num(row, "PDF:PageCount");
      if (!pages) {
        kept.push(`${lead.file}: exiftool found no pages in it, so it stays`);
        continue;
      }
      uploads.push({
        ...base,
        kind: "pdf",
        // oxlint-disable-next-line no-await-in-loop -- PDFs are few, and read in turn
        fingerprint: await hash(lead.file),
        exposure: {},
        pages,
        bytes: bytesOf(lead.file),
      });
      continue;
    }
    const fingerprint = row?.["File:ImageDataHash"];
    if (typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint)) {
      kept.push(`${lead.file}: exiftool found no pixels to fingerprint, so it stays`);
      continue;
    }
    let film: Probe | undefined;
    if (lead.kind === "video") {
      try {
        // oxlint-disable-next-line no-await-in-loop -- ffprobe is quick, and films are few
        film = await probe(lead.file);
      } catch (error) {
        kept.push(
          `${lead.file}: ffprobe could not read it (${(error as Error).message.split("\n")[0]}), so it stays`,
        );
        continue;
      }
      if (film.hdr) {
        kept.push(
          `${lead.file}: an HDR film's copies would look washed out; export an SDR copy (Rec. 709) to send`,
        );
        continue;
      }
    }
    // The place's center for the map: a named place's or the town's, never the picture's spot.
    // oxlint-disable-next-line no-await-in-loop -- the gazetteer asks exiftool, one at a time
    const pin = await places.pinOf(facts);
    const print = printOf(u.members.map((m) => m.info.file));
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
      // oxlint-disable-next-line no-await-in-loop -- a header read, one picture at a time
      ...(!film && (await hdr(lead.file)) ? { hdr: true } : {}),
      // oxlint-disable-next-line no-await-in-loop -- a header read, one picture at a time
      ...(!film && (await wide(lead.file)) ? { wide: true } : {}),
      ...(!film && print ? { print } : {}),
      ...(pin ? { pin: [pin.lat, pin.lon] as const } : {}),
    });
  }
  for (const file of downloads) {
    checkStop(job);
    uploads.push({
      kind: "file",
      file,
      name: basename(file),
      // oxlint-disable-next-line no-await-in-loop -- downloads are few, and read in turn
      fingerprint: await hash(file),
      passes: true,
      facts: noFacts(),
      exposure: {},
      bytes: bytesOf(file),
      type: typeOf(file),
    });
  }
  return { uploads, kept: kept.toSorted() };
};
