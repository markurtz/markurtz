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
import { finish, merged, type Plan, type Planned, readFiles, writePlan } from "./engine.ts";
import {
  type Fact,
  FACT_NAMES,
  type Facts,
  factText,
  has,
  isTagGroup,
  parseRelease,
  RELEASES,
  setFact,
} from "./facts.ts";
import type { FixResult } from "./fix.ts";
import { resultOf } from "./fix.ts";
import { ordered } from "./pairs.ts";
import { addTags, parseTags, type TagSpec } from "./tags.ts";
import { normalZone, parseStamp } from "./times.ts";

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
  /** The folders whose files Lightroom should read again (Metadata > Read Metadata from Files). */
  readonly lightroom: readonly string[];
}

/** A typed value as a fact's value; an error names what it should be. */
export const valueOf = (fact: Fact, raw: string): { value: Facts[Fact]; zone?: string } => {
  const v = raw.trim();
  if (fact === "taken") {
    const stamp = parseStamp(v);
    if (!stamp) throw new Error(`taken "${v}" is not a time such as 2024-12-24 10:00:00`);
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
    for (const [fact, raw] of Object.entries(edit.set ?? {}) as [Fact, string][]) {
      if (!FACT_NAMES.includes(fact)) bad(`no fact "${fact}"`);
      else
        try {
          set.set(fact, valueOf(fact, raw));
        } catch (error) {
          bad((error as Error).message);
        }
    }
    const clear = new Set<Fact>();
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

/**
 * Works out what edits would change, reading their files.
 *
 * @throws InputError for a bad value, naming each.
 */
export const planEdits = async (
  tool: ExifTool,
  edits: readonly FileEdit[],
  where?: (n: number, edit: FileEdit) => string,
): Promise<EditPlan> => {
  const wanted = checkEdits(edits, where);
  const all = [...new Set(wanted.flatMap((w) => w.files))];
  const { reads, skipped } = await readFiles(tool, all);
  const byFile = new Map(reads.map((r) => [r.info.file, r]));
  const scope = new Set<Fact>();
  const planned: Planned[] = wanted.flatMap((w) => {
    const members = ordered(w.files.flatMap((f) => (byFile.has(f) ? [byFile.get(f)!] : [])));
    if (!members.length) return [];
    const unit = { members, why: [] };
    let facts = merged(unit);
    for (const fact of w.clear) {
      delete (facts as Partial<Facts>)[fact];
      if (isTagGroup(fact) || fact === "keywords") facts[fact] = [];
      scope.add(fact);
    }
    for (const [fact, v] of w.set) {
      setFact(facts, fact, v.value);
      scope.add(fact);
      if (v.zone && !w.set.has("zone") && !w.clear.has("zone")) {
        facts.zone = v.zone;
        scope.add("zone");
      }
    }
    facts = addTags(withoutTags(facts, w.remove), w.add);
    for (const t of [...w.add, ...w.remove]) scope.add(t.group);
    return [{ unit, facts, guesses: [], cleared: w.clear }];
  });
  const plan = finish(planned, [], scope, false);
  const stamps = new Map<string, Stamp>();
  for (const r of reads)
    for (const f of [r.info.file, ...(r.info.sidecar ? [r.info.sidecar] : [])]) {
      const s = stampOf(f);
      if (s) stamps.set(f, s);
    }
  return { plan, files: all.length, skipped, stamps };
};

/** The edits that put back what a plan changes: each file's old values. */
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

/**
 * Writes a planned edit.
 *
 * @throws InputError when a file it read changed since it was planned: plan again and look.
 */
export const writeEdits = async (
  tool: ExifTool,
  edit: EditPlan,
  job: Job = {},
): Promise<EditResult> => {
  unchangedSince(edit.stamps);
  const { plan } = edit;
  const dryRun = job.dryRun === true;
  const { written, failed } = dryRun
    ? { written: 0, failed: [] }
    : await writePlan(tool, plan, false, job);
  const broke = new Set(failed.map((f) => f.file));
  const done = plan.writes.filter((w) => !broke.has(w.file));
  return {
    ...resultOf(plan, {
      files: edit.files,
      skipped: edit.skipped,
      dryRun,
      failed,
      written,
    }),
    undo: dryRun ? [] : undoOf({ ...plan, writes: done }),
    lightroom: dryRun ? [] : [...new Set(done.map((w) => dirname(w.file)))].toSorted(),
  };
};
