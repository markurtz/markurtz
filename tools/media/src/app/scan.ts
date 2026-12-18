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

import { existsSync } from "node:fs";
import { basename, dirname, relative, sep } from "node:path";
import { recordName, toolkitId } from "../catalog/gear.ts";
import { allRecords } from "../catalog/records.ts";
import { readFiles } from "../meta/engine.ts";
import { type Fact, type Facts, has, noFacts, same } from "../meta/facts.ts";
import { gather, kindOf, type Kind, NEEDS_EXPORT } from "../meta/files.ts";
import { pairUp, type Unit } from "../meta/pairs.ts";
import { merged } from "../meta/engine.ts";
import type { Gazetteer } from "../meta/places.ts";
import { ORIGINS } from "../shared/client.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { checkStop, type Job, partOf } from "../shared/job.ts";
import type { Probe } from "../sync/make/video.ts";
import { readFolder } from "../sync/read.ts";
import { NO_ROUTES, type Route, type Routes } from "../sync/settings.ts";
import { cameraOf as cameraName } from "../sync/record.ts";
import { type Absent, type Sources, type Standing, standingsOf } from "./status.ts";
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
  /** The fingerprint sync matches it by, with what the cloud has; none for a file sync can't read. */
  readonly fingerprint?: string;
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
  /** What it lacks: a RAW with no export, or an export with no original. */
  readonly alone?: string;
  /** The camera it came from: its serial, else its make and model. */
  readonly camera?: string;
  /** Its leader's size in pixels as it is shown, when known. */
  readonly width?: number;
  readonly height?: number;
  /** The facts its RAW's Lightroom sidecar and its export disagree on. */
  readonly disagree?: readonly Fact[];
  /** Its camera and lens as its record would name them, each with its Toolkit page if listed. */
  readonly gear?: readonly Gear[];
  /** People Lightroom named in its face regions that its Who tags don't have yet. */
  readonly faces?: readonly string[];
}

/** A camera or lens, with where Toolkit shows it. */
export interface Gear {
  readonly kind: "camera" | "lens";
  readonly name: string;
  /** Its item on the site's Toolkit page; none for gear Toolkit doesn't list yet. */
  readonly href?: string;
}

/** Pictures with the same pixels, by their paths. */
export interface Duplicate {
  readonly fingerprint: string;
  readonly files: readonly string[];
}

/** The facts a sidecar and its export should agree on: those the app writes into both. */
const SHARED: readonly Fact[] = [
  "title",
  "headline",
  "caption",
  "alt",
  "creator",
  "credit",
  "copyright",
  "release",
  "who",
  "what",
  "scene",
  "keywords",
  "lat",
  "lon",
  "town",
  "state",
  "country",
];

/** The facts a unit's RAW sidecar and its export both have, with different values. */
export const disagreeing = (unit: Unit): Fact[] => {
  const side = unit.members.find((m) => m.info.kind === "raw" && m.info.sidecar);
  const out = unit.members.find((m) => m.info.kind === "image");
  if (!side || !out) return [];
  return SHARED.filter(
    (f) => has(side.facts, f) && has(out.facts, f) && !same(side.facts[f], out.facts[f]),
  );
};

/**
 * The camera a unit came from: its make and model (the make once, if the model names it), and the
 * end of its serial, so two bodies of one model stay apart.
 */
const cameraOf = (unit: Unit): string | undefined => {
  const info = unit.members.find((m) => m.info.model)?.info;
  if (!info?.model) return undefined;
  const make = info.make ?? "";
  const name = info.model.startsWith(make) ? info.model : `${make} ${info.model}`;
  return info.serial ? `${name} #${info.serial.slice(-4)}` : name;
};

/** A folder as the app shows it. */
export interface FolderView {
  readonly folder: string;
  readonly stacks: readonly Stack[];
  /** Files no stack holds, each with why. */
  readonly kept: readonly string[];
  /** Pairings the readers weren't sure of. */
  readonly unsure: readonly string[];
  /** Files an item or gallery has that the folder lacks. */
  readonly absent: readonly Absent[];
  readonly problems: readonly string[];
  /** Pictures in the folder whose pixels another picture in the library has too. */
  readonly duplicates: readonly Duplicate[];
}

/**
 * How the app reads: its cached exiftool, gazetteer, ffprobe and file fingerprints, and where
 * standings come from.
 */
export interface Scanner {
  readonly tool: ExifTool;
  readonly places: Gazetteer;
  readonly probe: (file: string) => Promise<Probe>;
  readonly hash?: (file: string) => Promise<string>;
  readonly gallery: Sources["gallery"];
}

/** A unit's camera and lens, as a record names them, each linked to Toolkit where it's listed. */
export const gearOf = (unit: Unit): Gear[] => {
  const info = unit.members.find((m) => m.info.model)?.info;
  const lens = unit.members.find((m) => m.info.lens)?.info.lens;
  const named: [Gear["kind"], string | undefined][] = [
    ["camera", recordName(cameraName(info))],
    ["lens", recordName(lens)],
  ];
  return named.flatMap(([kind, name]) => {
    if (!name) return [];
    const id = toolkitId(name);
    return [{ kind, name, ...(id ? { href: `${ORIGINS.production}/toolkit/#${id}` } : {}) }];
  });
};

/** The people a unit's face regions name that its Who tags lack. */
export const facesOf = (unit: Unit, facts: Facts): string[] => {
  const who = new Set(facts.who.map((w) => (w.split("|").at(-1) as string).toLowerCase()));
  return [...new Set(unit.members.flatMap((m) => m.info.faces ?? []))].filter(
    (f) => !who.has(f.toLowerCase()),
  );
};

/** A stack from a unit, with its fingerprint when sync read one. */
const stackOf = (
  folder: string,
  unit: Unit,
  standings: readonly Standing[],
  fingerprint: string | undefined,
): Stack => {
  const lead = unit.members[0] as Unit["members"][number];
  const facts = merged(unit);
  const gear = gearOf(unit);
  const faces = facesOf(unit, facts);
  return {
    id: lead.info.file,
    ...(fingerprint === undefined ? {} : { fingerprint }),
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
    ...(aloneOf(unit) ? { alone: aloneOf(unit) as string } : {}),
    ...(cameraOf(unit) ? { camera: cameraOf(unit) as string } : {}),
    ...(lead.info.width && lead.info.height
      ? { width: lead.info.width, height: lead.info.height }
      : {}),
    ...(disagreeing(unit).length ? { disagree: disagreeing(unit) } : {}),
    ...(gear.length ? { gear } : {}),
    ...(faces.length ? { faces } : {}),
  };
};

/**
 * A camera's own file (a 360 film) as a stack of its own: shown, blocked everywhere it would go
 * until it has an export, and never sent as it is.
 */
export const sourceStack = (folder: string, file: string, routes: readonly Route[]): Stack => ({
  id: file,
  files: [{ file, kind: "source", name: relative(folder, file) }],
  why: [],
  facts: noFacts(),
  sources: {},
  standings: routes.map((r) => ({ to: r.item, status: "blocked", why: [NEEDS_EXPORT] })),
  alone: NEEDS_EXPORT,
});

/** Whether a path is a folder or in it. */
export const isIn = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder + sep);

/**
 * What a stack lacks, as Lightroom work goes: a RAW with no export, or an export (made with
 * Lightroom) with no original anywhere in the library. A phone's own pictures have no original.
 */
export const aloneOf = (unit: Unit): string | undefined => {
  const kinds = new Set(unit.members.map((m) => m.info.kind));
  if (kinds.has("raw") && !kinds.has("image") && !kinds.has("video")) return "a RAW with no export";
  const lead = unit.members[0]?.info;
  if (lead?.kind === "image" && !kinds.has("raw") && /lightroom/i.test(lead.software ?? ""))
    return "an export with no original";
  return undefined;
};

/**
 * Reads a folder and every folder beneath it, its files stacked with their pairs anywhere in the
 * library (a RAW in Originals with its export in Exports).
 *
 * Its progress counts files: first every file of the library is read (from the cache, but for
 * those new or changed), then each folder that holds a stack shown is checked, in a share of the
 * bar as large as the folder's part of the folder shown.
 *
 * @param folder An absolute path, in the library.
 * @param library The library's folders; those that are gone are left out.
 * @param routes Where each folder goes: its attached items.
 */
export const scanFolder = async (
  scanner: Scanner,
  folder: string,
  library: readonly string[],
  job: Job = {},
  routes: Routes = NO_ROUTES,
): Promise<FolderView> => {
  const files = gather([folder, ...library.filter((f) => existsSync(f))]);
  const span = Math.max(1, files.filter((f) => isIn(f, folder)).length);
  const total = files.length + span;
  const { reads, skipped } = await readFiles(
    scanner.tool,
    files,
    partOf(job, 0, files.length, total),
  );
  const pdfs = reads.filter((r) => r.info.kind === "pdf");
  const paired = pairUp(reads.filter((r) => r.info.kind !== "pdf"));
  const units = [...paired.units, ...pdfs.map((r) => ({ members: [r], why: [] }))].filter((u) =>
    u.members.some((m) => isIn(m.info.file, folder)),
  );

  // Each folder a shown stack has a file in goes where its routes say.
  const dirs = new Set(units.flatMap((u) => u.members.map((m) => dirname(m.info.file))));
  const byFolder = new Map<string, string[]>();
  for (const f of files)
    if (dirs.has(dirname(f))) byFolder.set(dirname(f), [...(byFolder.get(dirname(f)) ?? []), f]);
  const sources: Sources = { records: allRecords(), gallery: scanner.gallery };
  const standings = new Map<string, readonly Standing[]>();
  const absent: Absent[] = [];
  const problems: string[] = [];
  const prints = new Map<string, string[]>();
  const fingerprints = new Map<string, string>();
  const sizes = [...byFolder.values()].reduce((sum, own) => sum + own.length, 0);
  let at = files.length;
  for (const [dir, own] of byFolder) {
    checkStop(job);
    const size = (span * own.length) / sizes;
    const name = relative(folder, dir) || basename(dir);
    const part = partOf(job, at, size, total);
    /* oxlint-disable no-await-in-loop -- one folder at a time, each read on every exiftool */
    const read = await readFolder(scanner, own, {
      ...part,
      progress: (done, of) => part.progress?.(done, of, `Checking ${name}`),
    });
    const got = await standingsOf(routes(dir), read, sources);
    /* oxlint-enable no-await-in-loop */
    at += size;
    part.progress?.(1, 1, `Checking ${name}`);
    for (const [file, st] of Object.entries(got.files)) standings.set(file, st);
    for (const u of read.uploads) {
      fingerprints.set(u.file, u.fingerprint);
      if (u.kind === "image" || u.kind === "video")
        prints.set(u.fingerprint, [...(prints.get(u.fingerprint) ?? []), u.file]);
    }
    if (isIn(dir, folder)) {
      absent.push(...got.absent);
      problems.push(...got.problems);
      pruneThumbs(dir, own);
    }
  }
  const stacks = [
    ...units.map((u) =>
      stackOf(
        folder,
        u,
        standings.get(u.members[0]?.info.file ?? "") ?? [],
        u.members.map((m) => fingerprints.get(m.info.file)).find((f) => f !== undefined),
      ),
    ),
    ...skipped
      .filter((f) => kindOf(f) === "source" && isIn(f, folder))
      .map((f) => sourceStack(folder, f, routes(dirname(f)))),
  ].toSorted(
    (a, b) =>
      Number(!a.facts.taken) - Number(!b.facts.taken) ||
      (a.facts.taken ?? "").localeCompare(b.facts.taken ?? "") ||
      a.id.localeCompare(b.id),
  );
  for (const st of stacks) if (st.alone) problems.push(`${st.files[0]?.name}: ${st.alone}`);
  const kept = skipped
    .filter((f) => kindOf(f) !== "other" && kindOf(f) !== "source" && isIn(f, folder))
    .map((f) => `${relative(folder, f)}: exiftool could not read it`);
  const unsure = paired.unsure;
  const duplicates = [...prints]
    .filter(([, own]) => own.length > 1 && own.some((f) => isIn(f, folder)))
    .map(([fingerprint, own]) => ({ fingerprint, files: own.toSorted() }));
  return { folder, stacks, kept, unsure, absent, problems, duplicates };
};
