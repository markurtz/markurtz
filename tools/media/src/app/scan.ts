// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A folder as the app shows it: every file beneath it, put into stacks (a RAW with its exports, a
 * Live Photo's still and video, across the folder's subfolders), each with its facts, where each
 * fact came from, and where it stands with each place it goes. Read through the cache, so a folder
 * opens at once the second time.
 *
 * @module
 */

import { dirname, relative } from "node:path";
import { allRecords } from "../catalog/records.ts";
import { readFiles } from "../meta/engine.ts";
import type { Fact, Facts } from "../meta/facts.ts";
import { gather, kindOf, type Kind } from "../meta/files.ts";
import { pairUp, type Unit } from "../meta/pairs.ts";
import { merged } from "../meta/engine.ts";
import type { Gazetteer } from "../meta/places.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { checkStop, type Job, stepper } from "../shared/job.ts";
import type { Probe } from "../sync/make/video.ts";
import { readFolder } from "../sync/read.ts";
import { type Missing, type Sources, type Standing, standingsOf } from "./status.ts";
import { pruneThumbs } from "./thumbs.ts";

/** One file of a stack. */
export interface StackFile {
  readonly file: string;
  readonly kind: Kind;
  /** Its path from the folder shown. */
  readonly name: string;
}

/** Files that are one picture, as the grid shows them. */
export interface Stack {
  /** The leader's path, which names the stack. */
  readonly id: string;
  /** The leader first. */
  readonly files: readonly StackFile[];
  /** Why each file past the first joined. */
  readonly why: readonly string[];
  readonly facts: Facts;
  /** Where each fact came from, as the leader has it. */
  readonly sources: Partial<Record<Fact, string>>;
  /** Its day, `YYYY-MM-DD`, for grouping; none without a time. */
  readonly day?: string;
  /** Its standing with each place it goes. */
  readonly standings: readonly Standing[];
}

/** A folder as the app shows it. */
export interface FolderView {
  readonly folder: string;
  readonly stacks: readonly Stack[];
  /** Files no stack holds, each with why. */
  readonly kept: readonly string[];
  /** Pairings the readers weren't sure of. */
  readonly unsure: readonly string[];
  readonly missing: readonly Missing[];
  readonly problems: readonly string[];
}

/** How the app reads: its cached exiftool, gazetteer and ffprobe, and where standings come from. */
export interface Scanner {
  readonly tool: ExifTool;
  readonly places: Gazetteer;
  readonly probe: (file: string) => Promise<Probe>;
  readonly gallery: Sources["gallery"];
}

/** A stack from a unit. */
const stackOf = (folder: string, unit: Unit, standings: readonly Standing[]): Stack => {
  const lead = unit.members[0] as Unit["members"][number];
  const facts = merged(unit);
  return {
    id: lead.info.file,
    files: unit.members.map((m) => ({
      file: m.info.file,
      kind: m.info.kind,
      name: relative(folder, m.info.file),
    })),
    why: unit.why,
    facts,
    sources: lead.sources,
    ...(facts.taken ? { day: facts.taken.slice(0, 10) } : {}),
    standings,
  };
};

/**
 * Reads a folder and every folder beneath it.
 *
 * @param folder An absolute path.
 */
export const scanFolder = async (
  scanner: Scanner,
  folder: string,
  job: Job = {},
): Promise<FolderView> => {
  const files = gather([folder]);
  const byFolder = new Map<string, string[]>();
  for (const f of files) byFolder.set(dirname(f), [...(byFolder.get(dirname(f)) ?? []), f]);
  const step = stepper(job, byFolder.size + 1);
  const { reads, skipped } = await readFiles(scanner.tool, files);
  step("files");
  const pdfs = reads.filter((r) => r.info.kind === "pdf");
  const { units, unsure } = pairUp(reads.filter((r) => r.info.kind !== "pdf"));
  units.push(...pdfs.map((r) => ({ members: [r], why: [] })));

  const sources: Sources = { records: allRecords(), gallery: scanner.gallery };
  const standings = new Map<string, readonly Standing[]>();
  const kept: string[] = skipped
    .filter((f) => kindOf(f) !== "other")
    .map((f) => `${relative(folder, f)}: exiftool could not read it`);
  const missing: Missing[] = [];
  const problems: string[] = [];
  for (const [dir, own] of byFolder) {
    checkStop(job);
    /* oxlint-disable no-await-in-loop -- one exiftool, one folder at a time */
    const read = await readFolder(scanner, own);
    const got = await standingsOf(dir, read, sources);
    /* oxlint-enable no-await-in-loop */
    for (const [file, s] of Object.entries(got.files)) standings.set(file, s);
    missing.push(...got.missing);
    problems.push(...got.problems);
    pruneThumbs(dir, own);
    step(relative(folder, dir) || ".");
  }
  const stacks = units
    .map((u) => stackOf(folder, u, standings.get(u.members[0]?.info.file ?? "") ?? []))
    .toSorted(
      (a, b) =>
        Number(!a.facts.taken) - Number(!b.facts.taken) ||
        (a.facts.taken ?? "").localeCompare(b.facts.taken ?? "") ||
        a.id.localeCompare(b.id),
    );
  return { folder, stacks, kept, unsure, missing, problems };
};
