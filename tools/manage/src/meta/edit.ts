// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Exact edits to pictures' facts, as the app and a sheet make them: set a fact, clear it, add a tag
 * or take one off. A picture's paired files (an export with its RAW and the RAW's Lightroom
 * sidecar, a Live Photo's still and video) get the same facts.
 *
 * An edit is planned first, which reads the files and returns every field that would change. The
 * plan remembers each file's size and modified time: writing it refuses if any file changed since,
 * so what is written is what was previewed. Each write returns the edits that undo it: every file's
 * old value of every field it changed.
 *
 * @module
 */

import { statSync } from "node:fs";
import { dirname } from "node:path";
import { isUnder } from "@markurtz/media-contract/tags";
import type { ExifTool } from "../shared/exiftool.ts";
import { InputError, type Job } from "../shared/job.ts";
import {
  type Change,
  type Failure,
  finish,
  merged,
  type Plan,
  type Planned,
  readFiles,
  type WriteOptions,
  writePlan,
} from "./engine.ts";
import {
  type Fact,
  FACT_NAMES,
  type Facts,
  factText,
  has,
  isTagGroup,
  parseRelease,
  type Read,
  RELEASES,
  setFact,
} from "./facts.ts";
import type { FixResult } from "./fix.ts";
import { resultOf } from "./fix.ts";
import { ordered, pairUp } from "./pairs.ts";
import { Gazetteer } from "./places.ts";
import { addTags, parseTags, type TagSpec } from "./tags.ts";
import { isReal, normalZone, parseStamp } from "./times.ts";

/** One picture's edit. */
export interface FileEdit {
  /** The picture's files, each of which gets the same facts. */
  readonly files: readonly string[];
  /**
   * Facts to set, as typed: a time `2024-12-24 10:00:00` (with its zone after it, or not), a zone
   * `-03:00`, a number for lat, lon and rating, a release, and tags split by `;`.
   */
  readonly set?: Readonly<Partial<Record<Fact, string>>>;
  /** Facts to take out. */
  readonly clear?: readonly Fact[];
  /** Tags to add: `what|animals|penguin`, or a keyword. */
  readonly add?: readonly string[];
  /** Tags to take off, each with every tag under it. */
  readonly remove?: readonly string[];
}

/** A file's size and modified time, which say whether it changed. */
export interface Stamp {
  readonly size: number;
  readonly mtimeMs: number;
}

/** An edit worked out and not yet written. */
export interface EditPlan {
  readonly plan: Plan;
  /** How many files it was given. */
  readonly files: number;
  readonly skipped: readonly string[];
  /** Each file it read, and its sidecar, as it was when planned. */
  readonly stamps: ReadonlyMap<string, Stamp>;
}

/** What an edit did. */
export interface EditResult extends FixResult {
  /** The edits that put back every field it changed. */
  readonly undo: readonly FileEdit[];
  /** Every field it wrote, with its new value: an undo leaves alone a field changed since. */
  readonly wrote: readonly Change[];
  /** The folders whose files Lightroom should read again (Metadata > Read Metadata from Files). */
  readonly lightroom: readonly string[];
  /** Why it stopped before its last file, when it did: the files after weren't written. */
  readonly stopped?: unknown;
}

/** A typed value as a fact's value; an error names what it should be. */
export const valueOf = (fact: Fact, raw: string): { value: Facts[Fact]; zone?: string } => {
  const v = raw.trim();
  if (fact === "taken") {
    // A camera's odd time is read as it is; a typed one must be a real time, and its zone a zone.
    const stamp = parseStamp(v);
    if (!stamp || !isReal(stamp.local))
      throw new Error(`taken "${v}" is not a time such as 2024-12-24 10:00:00`);
    if (!stamp.zone && /[+\-\u2212]\d{2}:?\d{2}$/.test(v))
      throw new Error(`taken "${v}" ends in a zone that isn't one, such as -03:00`);
    return { value: stamp.local, ...(stamp.zone ? { zone: stamp.zone } : {}) };
  }
  if (fact === "zone") {
    const zone = normalZone(v);
    if (!zone) throw new Error(`zone "${v}" is not a zone such as -03:00`);
    return { value: zone };
  }
  if (fact === "rating") {
    if (!/^[0-5]$/.test(v)) throw new Error(`rating "${v}" is not 0 to 5 stars`);
    return { value: Number(v) };
  }
  if (fact === "lat" || fact === "lon") {
    const n = Number(v);
    const limit = fact === "lat" ? 90 : 180;
    if (v === "" || !Number.isFinite(n) || Math.abs(n) > limit)
      throw new Error(`${fact} "${v}" is not a number from -${limit} to ${limit}`);
    return { value: n };
  }
  if (fact === "release") {
    const release = parseRelease(v);
    if (!release) throw new Error(`release "${v}" is not one of ${RELEASES.join(", ")}`);
    return { value: release };
  }
  if (isTagGroup(fact) || fact === "keywords")
    return {
      value: v
        .split(";")
        .map((t) => t.trim())
        .filter((t) => t !== ""),
    };
  return { value: v };
};

/** An edit's parts, checked. */
interface Checked {
  readonly files: readonly string[];
  readonly set: ReadonlyMap<Fact, ReturnType<typeof valueOf>>;
  readonly clear: ReadonlySet<Fact>;
  readonly add: readonly TagSpec[];
  readonly remove: readonly TagSpec[];
}

/**
 * Checks every edit before anything is read: one bad value and nothing is planned.
 *
 * @param where Names an edit in an error, such as `row 3`.
 * @throws InputError naming every bad value.
 */
export const checkEdits = (
  edits: readonly FileEdit[],
  where: (n: number, edit: FileEdit) => string = (n) => `picture ${n + 1}`,
): Checked[] => {
  const errors: string[] = [];
  const out = edits.map((edit, n) => {
    const bad = (message: string): void => {
      errors.push(`${where(n, edit)}: ${message}`);
    };
    if (!edit.files.length) bad("no file");
    const set = new Map<Fact, ReturnType<typeof valueOf>>();
    const clear = new Set<Fact>();
    for (const [fact, raw] of Object.entries(edit.set ?? {}) as [Fact, string][]) {
      if (!FACT_NAMES.includes(fact)) bad(`no fact "${fact}"`);
      // A fact set to nothing is cleared: an empty Who or Title takes it out of the files.
      else if (!raw.trim()) clear.add(fact);
      else
        try {
          set.set(fact, valueOf(fact, raw));
        } catch (error) {
          bad((error as Error).message);
        }
    }
    for (const fact of edit.clear ?? [])
      if (FACT_NAMES.includes(fact)) clear.add(fact);
      else bad(`no fact "${fact}"`);
    const tags = (typed: readonly string[] | undefined): TagSpec[] => {
      try {
        return parseTags(typed ?? []);
      } catch (error) {
        bad((error as Error).message);
        return [];
      }
    };
    return { files: edit.files, set, clear, add: tags(edit.add), remove: tags(edit.remove) };
  });
  if (errors.length) throw new InputError(errors.join("\n"));
  return out;
};

/** Facts with these tags, and every tag under them, taken off. */
const withoutTags = (facts: Facts, tags: readonly TagSpec[]): Facts => {
  const out = { ...facts };
  for (const t of tags)
    out[t.group] = out[t.group].filter((x) =>
      t.group === "keywords" ? x.toLowerCase() !== t.name.toLowerCase() : !isUnder(x, t.name),
    );
  return out;
};

/** Facts with a checked edit laid over them, as its write would leave them. */
const withChecked = (was: Facts, w: Omit<Checked, "files">): Facts => {
  const facts: Facts = {
    ...was,
    who: [...was.who],
    what: [...was.what],
    scene: [...was.scene],
    keywords: [...was.keywords],
  };
  for (const fact of w.clear) {
    delete (facts as Partial<Facts>)[fact];
    if (isTagGroup(fact) || fact === "keywords") facts[fact] = [];
  }
  for (const [fact, v] of w.set) {
    setFact(facts, fact, v.value);
    if (v.zone && !w.set.has("zone") && !w.clear.has("zone")) facts.zone = v.zone;
  }
  return addTags(withoutTags(facts, w.remove), w.add);
};

/**
 * A picture's facts as they will be once these edits are written: each edit that names one of
 * its files laid over them, in order. Nothing is read or written; an edit that can't be checked
 * is refused, as its write would be.
 *
 * @throws InputError for an edit with a bad value.
 */
export const factsWith = (
  facts: Facts,
  files: readonly string[],
  edits: readonly FileEdit[],
): Facts => {
  const own = edits.filter((e) => e.files.some((f) => files.includes(f)));
  if (!own.length) return facts;
  return checkEdits(own).reduce((was, w) => withChecked(was, w), facts);
};

/** A file's size and modified time, or nothing for one that's gone. */
export const stampOf = (file: string): Stamp | undefined => {
  const s = statSync(file, { throwIfNoEntry: false });
  return s && { size: s.size, mtimeMs: s.mtimeMs };
};

/**
 * Refuses a write when a file changed since it was previewed.
 *
 * @throws InputError naming each file that did.
 */
export const unchangedSince = (stamps: ReadonlyMap<string, Stamp>): void => {
  const moved = [...stamps].filter(([file, s]) => {
    const now = stampOf(file);
    return !now || now.size !== s.size || now.mtimeMs !== s.mtimeMs;
  });
  if (moved.length)
    throw new InputError(
      `changed since the preview, so nothing was written: ${moved.map(([f]) => f).join(", ")}`,
    );
};

/** The facts that name a place. */
const PLACE_NAMES = ["location", "town", "state", "country", "countryCode"] as const;

/** Whether an edit moves a picture without naming where it now is. */
const movedOnly = (w: Checked): boolean =>
  (w.set.has("lat") || w.set.has("lon")) &&
  !PLACE_NAMES.some((f) => w.set.has(f) || w.clear.has(f));

/**
 * Names the place a moved picture is now at, as the fixer would: the place service's name for the
 * spot (a town within TOWN_KM of it, a harbour, a sea), offline a town within TOWN_KM, else the
 * country its outline gives; the old names go.
 *
 * @returns The facts it names, set or taken out.
 */
const namesAt = async (gazetteer: Gazetteer, facts: Facts): Promise<readonly Fact[]> => {
  if (facts.lat === undefined || facts.lon === undefined) return [];
  const at = await gazetteer.nameAt({ lat: facts.lat, lon: facts.lon });
  for (const f of PLACE_NAMES) {
    const value = at?.[f];
    if (value) facts[f] = value;
    else delete facts[f];
  }
  return PLACE_NAMES;
};

/**
 * Works out what edits would change, reading their files. A picture moved to a new lat and lon,
 * with no town given, gets the names of the place it is now at, unless `naming` is off: a fix
 * has named its places already, and an undo puts back exactly what was there.
 *
 * @throws InputError for a bad value, naming each.
 */
export const planEdits = async (
  tool: ExifTool,
  edits: readonly FileEdit[],
  where?: (n: number, edit: FileEdit) => string,
  { naming = true }: { readonly naming?: boolean } = {},
): Promise<EditPlan> => {
  const wanted = checkEdits(edits, where);
  const all = [...new Set(wanted.flatMap((w) => w.files))];
  const { reads, skipped } = await readFiles(tool, all);
  const byFile = new Map(reads.map((r) => [r.info.file, r]));
  const gazetteer = new Gazetteer(tool);
  // Each edit is about its own facts: one picture's edit never writes another's facts into it,
  // even where its paired files disagree on them. Edits that share a file build on each other,
  // in order, whatever other files each names: a zone given after a shift writes the shifted time
  // with it, never the file's, and a tag added to one picture keeps the tag an earlier edit gave
  // it with others. Each file comes out in one plan, so it is written, and undone, once.
  const after = new Map<string, { facts: Facts; scope: Set<Fact> }>();
  /* oxlint-disable no-await-in-loop -- edits in order: each builds on the ones before it */
  for (const w of wanted) {
    const members = ordered(w.files.flatMap((f) => (byFile.has(f) ? [byFile.get(f)!] : [])));
    if (!members.length) continue;
    const scope = new Set<Fact>(w.clear);
    for (const [fact, v] of w.set) {
      scope.add(fact);
      if (v.zone && !w.set.has("zone") && !w.clear.has("zone")) scope.add("zone");
    }
    for (const t of [...w.add, ...w.remove]) scope.add(t.group);
    // An edit of several pictures is each picture's own: only one picture's files (a RAW and
    // its export, a Live Photo's two) share facts, the export's leading. Those no edit has
    // touched yet, or that an earlier edit left alike, take the edit together. Where earlier
    // edits left them apart (one of them edited alone), each takes it over what it was left
    // with, never over another's facts.
    const starts = pairUp(members).units.flatMap((unit) => {
      const files = ordered(unit.members);
      const prior = files.map((m) => after.get(m.info.file)?.facts);
      return prior.every((p) => p === prior[0])
        ? [{ files, from: prior[0] ?? merged({ members: files, why: [] }) }]
        : files.map((m, n) => ({ files: [m], from: prior[n] ?? m.facts }));
    });
    for (const { files, from } of starts) {
      const facts = withChecked(from, w);
      const own = new Set(scope);
      // Named where it is after this edit, before a later one builds on it.
      if (naming && movedOnly(w)) for (const f of await namesAt(gazetteer, facts)) own.add(f);
      for (const m of files)
        after.set(m.info.file, {
          facts,
          scope: new Set([...(after.get(m.info.file)?.scope ?? []), ...own]),
        });
    }
  }
  /* oxlint-enable no-await-in-loop */
  // Files left with the same facts, the same ones edited, are one picture's: one plan for them.
  const units = new Map<string, Read[]>();
  const planned: Planned[] = [];
  const ids = new Map<Facts, number>();
  for (const r of ordered(reads)) {
    // Every file read is one an edit names, so each has what its edits left it with.
    const left = after.get(r.info.file)!;
    if (!ids.has(left.facts)) ids.set(left.facts, ids.size);
    const key = `${ids.get(left.facts)} ${[...left.scope].toSorted().join(" ")}`;
    const members = units.get(key);
    if (members) members.push(r);
    else {
      const first = [r];
      units.set(key, first);
      planned.push({
        unit: { members: first, why: [] },
        facts: left.facts,
        guesses: [],
        // What the edits leave a picture without is cleared in its files, not left as it was:
        // a fact taken out, an old place name, a group whose last tag went.
        cleared: new Set([...left.scope].filter((f) => !has(left.facts, f))),
        scope: left.scope,
      });
    }
  }
  const scope = new Set<Fact>();
  for (const p of planned) for (const f of p.scope ?? []) scope.add(f);
  const plan = finish(planned, [], scope);
  const stamps = new Map<string, Stamp>();
  for (const r of reads)
    for (const f of [r.info.file, ...(r.info.sidecar ? [r.info.sidecar] : [])]) {
      const s = stampOf(f);
      if (s) stamps.set(f, s);
    }
  return { plan, files: all.length, skipped, stamps };
};

/**
 * The edits that put back what a plan changes: each file's old values. A RAW's old values are as
 * read with its Lightroom sidecar, so an undo puts back what Lightroom showed, even where the
 * RAW's own embedded value differed from its sidecar's.
 */
export const undoOf = (plan: Plan): FileEdit[] => {
  const written = new Set(plan.writes.map((w) => w.file));
  return plan.planned.flatMap((p) =>
    p.unit.members.flatMap((m) => {
      if (!written.has(m.info.file)) return [];
      const fields = [
        ...new Set(
          plan.changes
            .filter((c) => c.file === m.info.file && (FACT_NAMES as string[]).includes(c.field))
            .map((c) => c.field as Fact),
        ),
      ];
      const set: Partial<Record<Fact, string>> = {};
      const clear: Fact[] = [];
      for (const f of fields)
        if (has(m.facts, f)) set[f] = factText(m.facts, f);
        else clear.push(f);
      return [
        {
          files: [m.info.file],
          ...(Object.keys(set).length ? { set } : {}),
          ...(clear.length ? { clear } : {}),
        },
      ];
    }),
  );
};

/** The facts read back after a write to see that they landed: times and places. */
const LANDED: ReadonlySet<string> = new Set([
  "taken",
  "zone",
  "lat",
  "lon",
  "location",
  "town",
  "state",
  "country",
  "countryCode",
]);

/** How far a point read back may be from the one written, in degrees: a file keeps fractions. */
const POINT_SLACK = 0.000_01;

/** Whether a fact read back from a file is the one planned for it. */
const landed = (field: string, there: string, to: string): boolean => {
  if (there === to) return true;
  if (field !== "lat" && field !== "lon") return false;
  return there !== "" && to !== "" && Math.abs(Number(there) - Number(to)) <= POINT_SLACK;
};

/**
 * Reads the written files back and names each time or place fact that didn't land as planned:
 * the last change planned to each, as later edits of a picture build on earlier ones.
 */
const missedOf = async (
  tool: ExifTool,
  changes: readonly Change[],
  files: ReadonlySet<string>,
): Promise<Failure[]> => {
  const last = new Map<string, Change>();
  for (const c of changes)
    if (files.has(c.file) && LANDED.has(c.field)) last.set(`${c.file}\n${c.field}`, c);
  if (!last.size) return [];
  const { reads } = await readFiles(tool, [...new Set([...last.values()].map((c) => c.file))]);
  const now = new Map(reads.map((r) => [r.info.file, r.facts]));
  return [...last.values()].flatMap((c) => {
    const facts = now.get(c.file);
    const there = facts ? factText(facts, c.field as Fact) : "";
    return landed(c.field, there, c.to)
      ? []
      : [
          {
            file: c.file,
            error: `${c.field} didn't land: the file reads "${there}", not "${c.to}"`,
          },
        ];
  });
};

/**
 * Writes a planned edit, then reads the files back: a time or place that didn't land is failed.
 *
 * @throws InputError when a file it read changed since it was planned: plan again and look.
 */
export const writeEdits = async (
  tool: ExifTool,
  edit: EditPlan,
  job: Job = {},
  before?: (undo: readonly FileEdit[]) => void,
  options: WriteOptions = {},
): Promise<EditResult> => {
  unchangedSince(edit.stamps);
  const { plan } = edit;
  const dryRun = job.dryRun === true;
  const {
    written,
    failed,
    done: wroteFiles,
    stopped,
  } = dryRun
    ? { written: 0, failed: [], done: [], stopped: undefined }
    : await writePlan(
        tool,
        plan,
        job,
        before && ((w) => before(undoOf({ ...plan, writes: [w] }))),
        options,
      );
  const whole = new Set(wroteFiles);
  const done = plan.writes.filter((w) => whole.has(w.file));
  if (!dryRun && whole.size) failed.push(...(await missedOf(tool, plan.changes, whole)));
  return {
    ...resultOf(plan, {
      files: edit.files,
      skipped: edit.skipped,
      dryRun,
      failed,
      written,
    }),
    undo: dryRun ? [] : undoOf({ ...plan, writes: done }),
    wrote: dryRun
      ? []
      : plan.changes.filter(
          (c) => whole.has(c.file) && (FACT_NAMES as readonly string[]).includes(c.field),
        ),
    lightroom: dryRun ? [] : [...new Set(done.map((w) => dirname(w.file)))].toSorted(),
    ...(stopped === undefined ? {} : { stopped }),
  };
};
