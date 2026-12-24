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
import { readableRecords } from "../catalog/records.ts";
import { readFiles, unreadOf } from "../meta/engine.ts";
import {
  type DynamicRange,
  type Fact,
  type Facts,
  type FileInfo,
  has,
  noFacts,
  same,
} from "../meta/facts.ts";
import {
  exportOf,
  gather,
  isTiff,
  kindOf,
  type Kind,
  NEEDS_EXPORT,
  printOf,
  RAW_NEEDS_EXPORT,
  TIFF_NEEDS_EXPORT,
} from "../meta/files.ts";
import { pairUp, type Unit } from "../meta/pairs.ts";
import { merged } from "../meta/engine.ts";
import type { FileEdit } from "../meta/edit.ts";
import type { Gazetteer } from "../meta/places.ts";
import { ORIGINS } from "../shared/client.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { checkStop, type Job, partOf } from "../shared/job.ts";
import type { Probe } from "../sync/make/video.ts";
import { readFolder } from "../sync/read.ts";
import { withHeldEdits } from "../sync/send.ts";
import { tickedTest } from "../sync/ticked.ts";
import { NO_ROUTES, type Route, type Routes } from "../sync/settings.ts";
import { cameraOf as cameraName } from "../sync/record.ts";
import { type Absent, type Sources, type Standing, standingsOf, type Unchecked } from "./status.ts";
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
  /** Its leader's dynamic range, when it is HDR: kept on the site, or lost. */
  readonly range?: DynamicRange;
  /** Its leader's color, for a picture. */
  readonly color?: Color;
  /** Its print file: a TIFF of the same name beside its export. */
  readonly print?: PrintFile;
}

/** A picture's color profile and bits a channel, as its file has them. */
export interface Color {
  /** Its profile's name; none for a file with no profile, which counts as sRGB. */
  readonly profile?: string;
  readonly bits?: number;
}

/** A picture's print file, and its color. */
export interface PrintFile extends Color {
  readonly file: string;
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
  /** The places whose standings couldn't be worked out, each with why. */
  readonly unchecked: readonly Unchecked[];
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
  readonly hdr?: (file: string) => Promise<boolean>;
  readonly wide?: (file: string) => Promise<boolean>;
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
  nameOf: (file: string) => string,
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
      name: nameOf(m.info.file),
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
    ...(lead.info.range ? { range: lead.info.range } : {}),
    ...(lead.info.kind === "image" ? { color: colorFacts(lead.info) } : {}),
    ...(printFile(unit) ? { print: printFile(unit) as PrintFile } : {}),
  };
};

/** A picture's color, as exiftool read it. */
const colorFacts = (info: FileInfo): Color => ({
  ...(info.profile ? { profile: info.profile } : {}),
  ...(info.bits ? { bits: info.bits } : {}),
});

/** A stack's print file: a TIFF that came with its export, with its color. */
const printFile = (unit: Unit): PrintFile | undefined => {
  const file = printOf(unit.members.map((m) => m.info.file));
  const info = unit.members.find((m) => m.info.file === file)?.info;
  return file && info ? { file, ...colorFacts(info) } : undefined;
};

/** The places a file's folder sends it: its folder's routes. */
const goingFrom = (routes: (dir: string) => readonly Route[], file: string): readonly Route[] =>
  routes(dirname(file));

/**
 * A camera's own file (a 360 film) as a stack of its own: shown, blocked everywhere it would go
 * until it has an export, and never sent as it is.
 */
export const sourceStack = (
  name: string,
  file: string,
  routes: readonly Route[],
  ticked: (item: string, file: string) => boolean,
): Stack => ({
  id: file,
  files: [{ file, kind: "source", name }],
  why: [],
  facts: noFacts(),
  sources: {},
  standings: routes.map((r) => needsExport(r.item, ticked(r.item, file), NEEDS_EXPORT)),
  alone: NEEDS_EXPORT,
});

/** Whether a stack goes somewhere and is ticked nowhere it goes. */
const unticked = (st: Stack): boolean =>
  st.standings.length > 0 && st.standings.every((x) => x.status === "not selected");

/** A file sync never sends where it is ticked: blocked there, for the export it needs. */
const needsExport = (to: string, ticked: boolean, why: string): Standing =>
  ticked ? { to, status: "blocked", why: [why] } : { to, status: "not selected" };

/**
 * A stack's standings: as sync works them out from what it sends, but a RAW or a print file with
 * no export, which sync never sends, is blocked everywhere its folder goes, for the export it needs.
 */
const standingOf = (
  unit: Unit,
  standings: readonly Standing[],
  routes: (dir: string) => readonly Route[],
  ticked: (item: string, file: string) => boolean,
): readonly Standing[] => {
  const lead = unit.members[0]?.info.file;
  const alone = aloneOf(unit);
  if (standings.length || lead === undefined || (alone !== RAW_ALONE && alone !== TIFF_ALONE))
    return standings;
  return goingFrom(routes, lead).map((r) =>
    needsExport(
      r.item,
      ticked(r.item, lead),
      alone === RAW_ALONE ? RAW_NEEDS_EXPORT : TIFF_NEEDS_EXPORT,
    ),
  );
};

/** Why a camera's own file is in its export's stack. */
export const SOURCE_OF_EXPORT = "the camera's own file this was exported from";

/** A stack with the camera's own files it was exported from, which go with it, never sent. */
const withSources = (
  stack: Stack,
  sources: readonly string[],
  nameOf: (file: string) => string,
): Stack =>
  sources.length
    ? {
        ...stack,
        files: [
          ...stack.files,
          ...sources.map((file) => ({ file, kind: "source" as const, name: nameOf(file) })),
        ],
        why: [...stack.why, ...sources.map(() => SOURCE_OF_EXPORT)],
      }
    : stack;

/** Whether a path is a folder or in it. */
export const isIn = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder + sep);

/** What a print file (a TIFF) with no export of the same name lacks. */
export const TIFF_ALONE = "a print file with no export";

/** What a RAW with no export lacks. */
export const RAW_ALONE = "a RAW with no export";

/** Why a file alone needs an export: a camera's own, a RAW's, a print file's. */
const NEEDS_ONE: ReadonlySet<string> = new Set([NEEDS_EXPORT, RAW_ALONE, TIFF_ALONE]);

/**
 * What a stack lacks, as Lightroom work goes: a RAW with no export, or an export (made with
 * Lightroom) with no original anywhere in the library. A phone's own pictures have no original.
 */
export const aloneOf = (unit: Unit): string | undefined => {
  const kinds = new Set(unit.members.map((m) => m.info.kind));
  if (isTiff(unit.members[0]?.info.file ?? "")) return TIFF_ALONE;
  if (kinds.has("raw") && !kinds.has("image") && !kinds.has("video")) return RAW_ALONE;
  const lead = unit.members[0]?.info;
  if (lead?.kind === "image" && !kinds.has("raw") && /lightroom/i.test(lead.software ?? ""))
    return "an export with no original";
  return undefined;
};

/**
 * Reads folders and every folder beneath them, as one: an album's folders, their files stacked
 * with their pairs anywhere in the library (a RAW in Originals with its export in Exports), each
 * stack once however many of the folders it has files in.
 *
 * Its progress counts files: first every file of the library new or changed since it was last
 * read (the rest answer from the cache, and take no part of the bar), then the folders that hold
 * a stack shown are checked, those that go to
 * the same places together, in a share of the bar as large as their part of the folders shown.
 * Folders that go to the same places are checked as one, as Sync sends them: a picture of the
 * place's record is missing only when none of them has it.
 *
 * @param folders Absolute paths, in the library: one folder, or an album's.
 * @param library The library's folders; those that are gone are left out.
 * @param routes Where each folder goes: its attached items.
 */
export const scanFolder = async (
  scanner: Scanner,
  folders: string | readonly string[],
  library: readonly string[],
  job: Job = {},
  routes: Routes = NO_ROUTES,
  held: readonly FileEdit[] = [],
): Promise<FolderView> => {
  const roots = typeof folders === "string" ? [folders] : folders;
  const first = roots[0] as string;
  /** Whether a file is in one of the folders read. */
  const inside = (file: string): boolean => roots.some((r) => isIn(file, r));
  /** A file's name as shown: from the folder read that holds it, else from the first. */
  const nameOf = (file: string): string =>
    relative(roots.find((r) => isIn(file, r)) ?? first, file);
  const files = gather([...roots, ...library.filter((f) => existsSync(f))]);
  const span = Math.max(1, files.filter(inside).length);
  // The bar counts what the album waits on: the files not read before, then its own to check.
  // A library read once answers from its cache, so opening an album in it is its own files.
  const unread = unreadOf(scanner.tool, files);
  const total = unread + span;
  const { reads, skipped } = await readFiles(scanner.tool, files, partOf(job, 0, unread, total));
  const pdfs = reads.filter((r) => r.info.kind === "pdf");
  const paired = pairUp(reads.filter((r) => r.info.kind !== "pdf"));
  const units = [...paired.units, ...pdfs.map((r) => ({ members: [r], why: [] }))].filter((u) =>
    u.members.some((m) => inside(m.info.file)),
  );

  // Each folder a shown stack has a file in goes where its routes say; those that go to the same
  // places are read as one. One with no routes goes to the item that has its files: on its own.
  const dirs = new Set(units.flatMap((u) => u.members.map((m) => dirname(m.info.file))));
  // Of a folder outside those read (it holds a shown picture's other file, such as its RAW),
  // only the files shown are checked: the rest are another album's, and its own check's.
  const shownFiles = new Set(units.flatMap((u) => u.members.map((m) => m.info.file)));
  const groups = new Map<string, { routes: readonly Route[]; dirs: string[]; files: string[] }>();
  for (const f of files) {
    const dir = dirname(f);
    if (!dirs.has(dir) || (!inside(f) && !shownFiles.has(f))) continue;
    const to = routes(dir);
    const key = to.length ? JSON.stringify(to) : `\0${dir}`;
    const group = groups.get(key) ?? { routes: to, dirs: [], files: [] };
    if (!group.dirs.includes(dir)) group.dirs.push(dir);
    group.files.push(f);
    groups.set(key, group);
  }
  const { records, broken } = readableRecords();
  const sources: Sources = { records, broken, gallery: scanner.gallery };
  const standings = new Map<string, readonly Standing[]>();
  /** Each place's missing pictures, with how many of the groups going there miss each. */
  const missing = new Map<string, { absent: Absent; times: number }>();
  const going = new Map<string, number>();
  const problems: string[] = [];
  const unchecked: Unchecked[] = [];
  const prints = new Map<string, string[]>();
  const fingerprints = new Map<string, string>();
  const sizes = [...groups.values()].reduce((sum, g) => sum + g.files.length, 0);
  let at = unread;
  for (const group of groups.values()) {
    checkStop(job);
    const size = (span * group.files.length) / sizes;
    const [lead, ...more] = group.dirs.map((d) => (inside(d) ? nameOf(d) : "") || basename(d));
    const name = more.length ? `${lead} and ${more.length} more` : (lead as string);
    const part = partOf(job, at, size, total);
    /* oxlint-disable no-await-in-loop -- one group at a time, each read on every exiftool */
    const read = await readFolder(scanner, group.files, {
      ...part,
      progress: (done, of) => part.progress?.(done, of, `Checking ${name}`),
    });
    // Each standing is judged on the picture as it will be: its held edits laid over its file.
    const got = await standingsOf(group.routes, withHeldEdits(read, held), sources);
    /* oxlint-enable no-await-in-loop */
    at += size;
    part.progress?.(1, 1, `Checking ${name}`);
    for (const [file, st] of Object.entries(got.files)) standings.set(file, st);
    for (const u of read.uploads) {
      fingerprints.set(u.file, u.fingerprint);
      if (u.kind === "image" || u.kind === "video")
        prints.set(u.fingerprint, [...(prints.get(u.fingerprint) ?? []), u.file]);
    }
    if (group.dirs.some(inside)) {
      for (const to of new Set(got.places)) going.set(to, (going.get(to) ?? 0) + 1);
      for (const a of got.absent) {
        const key = `${a.to}\n${a.name}`;
        missing.set(key, { absent: a, times: (missing.get(key)?.times ?? 0) + 1 });
      }
      problems.push(...got.problems);
      unchecked.push(...got.failed);
      for (const dir of group.dirs.filter(inside))
        pruneThumbs(
          dir,
          group.files.filter((f) => dirname(f) === dir),
        );
    }
  }
  // Folders going to one place apart each miss what the others hold.
  const absent = [...missing.values()]
    .filter((m) => m.times === going.get(m.absent.to))
    .map((m) => m.absent);
  // Whether a file is ticked for an item, each item's list read once. A source file has no
  // fingerprint of its own: one of a ticked picture's name is that picture's only while the
  // picture itself isn't among the folders' files.
  const here = new Set(fingerprints.values());
  const lists = new Map<string, (f: { file: string }) => boolean>();
  const ticked = (item: string, file: string): boolean => {
    let test = lists.get(item);
    if (!test) {
      // An item whose record can't be read has none ticked until it can be.
      try {
        test = tickedTest(item, undefined, undefined, here);
      } catch {
        test = () => false;
      }
      lists.set(item, test);
    }
    return test({ file });
  };
  // A camera's own file beside its export goes with it; alone, it needs one.
  const leaders = units.flatMap((u) => u.members[0]?.info.file ?? []);
  const own = skipped.filter((f) => kindOf(f) === "source" && inside(f));
  const exported = new Map(
    own.flatMap((f) => {
      const to = exportOf(f, leaders);
      return to === undefined ? [] : [[f, to] as const];
    }),
  );
  const alone = own.filter((f) => !exported.has(f));
  const stacks = [
    ...units.map((u) =>
      withSources(
        stackOf(
          nameOf,
          u,
          standingOf(u, standings.get(u.members[0]?.info.file ?? "") ?? [], routes, ticked),
          u.members.map((m) => fingerprints.get(m.info.file)).find((f) => f !== undefined),
        ),
        [...exported].flatMap(([f, to]) => (to === u.members[0]?.info.file ? [f] : [])),
        nameOf,
      ),
    ),
    ...alone.map((f) => sourceStack(nameOf(f), f, goingFrom(routes, f), ticked)),
  ].toSorted(
    (a, b) =>
      Number(!a.facts.taken) - Number(!b.facts.taken) ||
      (a.facts.taken ?? "").localeCompare(b.facts.taken ?? "") ||
      a.id.localeCompare(b.id),
  );
  // One ticked nowhere needs nothing: it isn't meant to go.
  for (const st of stacks)
    if (st.alone && !(NEEDS_ONE.has(st.alone) && unticked(st)))
      problems.push(`${st.files[0]?.name}: ${st.alone}`);
  const kept = skipped
    .filter((f) => kindOf(f) !== "other" && kindOf(f) !== "source" && inside(f))
    .map((f) => `${nameOf(f)}: exiftool could not read it`);
  const unsure = paired.unsure;
  const duplicates = [...prints]
    .filter(([, dupes]) => dupes.length > 1 && dupes.some(inside))
    .map(([fingerprint, dupes]) => ({ fingerprint, files: dupes.toSorted() }));
  // Each group of folders reads the same records, so the same problem can come from several.
  return {
    folder: first,
    stacks,
    kept,
    unsure,
    absent,
    problems: [...new Set(problems)],
    unchecked,
    duplicates,
  };
};
