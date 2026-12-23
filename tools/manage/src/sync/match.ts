// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Matching a folder's files with an item's record, by fingerprint, so no state is kept on the
 * Mac. Each file gets one outcome:
 *
 * - new: a file the item has never had; it takes the next free number.
 * - re-edited: a file of the same name with new pixels (or bytes); new web copies go up.
 * - renamed: a new name for pixels already published.
 * - details changed: the same pixels with new facts the copies don't carry; the record changes
 *   and nothing goes up.
 * - repaired: the same pixels, but the host lacks a web copy, the copies are made a new way, a
 *   picture's or film's copies would say something new (its words, place, tags or rights), or a
 *   download's new name needs a new address.
 * - same: nothing changed.
 * - missing: in the record, gone from the folder; reported and left alone.
 *
 * A published picture that no longer passes the select rule is reported, never removed.
 *
 * @module
 */

import {
  downloadFile,
  filmFile,
  hdrFile,
  imageFile,
  posterFile,
} from "@markurtz/media-contract/files";
import {
  fileKey,
  type MediaRecord,
  type Outcome,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { forcedFrom } from "./make/image.ts";

/** A file in the folder, read and fingerprinted. */
export interface Candidate {
  /** The file that goes up. */
  readonly file: string;
  /** Its file name. */
  readonly name: string;
  /** A sha256 of its pixels (pictures and films) or of the whole file. */
  readonly fingerprint: string;
  /** Its capture time, `YYYY-MM-DD HH:MM:SS`, for numbering new files in time order. */
  readonly taken?: string | undefined;
  /** Whether it passes the select rule. */
  readonly passes: boolean;
}

/** One file's outcome in a run. */
export interface Step<C extends Candidate = Candidate> {
  readonly outcome: Outcome;
  /** Its number in the item: a new file's is given here. */
  readonly n: number;
  /** The file in the folder; none for a missing file. */
  readonly candidate?: C;
  /** The record's file before the run; none for a new file. */
  readonly before?: RecordFile;
}

/** What a run would do to one item. */
export interface Diff<C extends Candidate = Candidate> {
  /** Every file's outcome: the folder's files that pass, then the record's missing files. */
  readonly steps: readonly Step<C>[];
  /** Published files whose picture no longer passes the rule. */
  readonly notPassing: readonly RecordFile[];
  /** How many of the folder's pictures the rule left out. */
  readonly leftOut: number;
}

/** A value as text with its keys sorted, so two records' files compare whatever their order. */
export const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

/**
 * The host keys of a file's web copies: a picture's widths, and an HDR picture's HDR widths; a film's copies and poster; a PDF
 * itself and its cover's widths; a download itself.
 */
export const copiesOf = (path: string, f: RecordFile): string[] => {
  const key = fileKey(path, f.n);
  const widths = (f.widths ?? []).map((w) => imageFile(key, f.version, w));
  if (f.kind === "video")
    return [
      ...(f.copies ?? []).map((c) => filmFile(key, f.version, c)),
      posterFile(key, f.version),
    ];
  if (f.kind === "image")
    return f.hdr ? [...widths, ...(f.widths ?? []).map((w) => hdrFile(key, f.version, w))] : widths;
  return [downloadFile(key, f.version, f.name), ...widths];
};

/**
 * Matches a folder's files with an item's record.
 *
 * @param path The item's page path.
 * @param record Its record.
 * @param candidates The folder's files, passing the rule or not.
 * @param on What the run must know of a known file: the version its copies should have, the
 *   record's file as the run would write it (to see if its details changed), and whether the
 *   host has its copies.
 */
export const diffItem = <C extends Candidate>(
  path: string,
  record: MediaRecord,
  candidates: readonly C[],
  on: {
    /** A file's version, from its record entry as the run would write it. */
    readonly version: (c: C, entry: RecordFile) => string;
    readonly entry: (c: C, before: RecordFile) => RecordFile;
    readonly hosted: (key: string) => boolean;
    /** Repair every file whose pixels are the same, so its copies go up again. */
    readonly force?: boolean;
    /** The files given are a few added by hand, not the folder: the record's others aren't missing. */
    readonly added?: boolean;
  },
): Diff<C> => {
  const byPrint = new Map(record.files.map((f) => [f.fingerprint, f]));
  const byName = new Map(record.files.map((f) => [f.name.toLowerCase(), f]));
  const used = new Set<number>();
  const claim = (c: C): RecordFile | undefined => {
    const f = byPrint.get(c.fingerprint) ?? byName.get(c.name.toLowerCase());
    if (!f || used.has(f.n)) return undefined;
    used.add(f.n);
    return f;
  };
  // Pixels first, so a renamed picture keeps its number before a name is matched.
  const ordered = [...candidates].toSorted(
    (a, b) => Number(!byPrint.has(a.fingerprint)) - Number(!byPrint.has(b.fingerprint)),
  );
  const matched = new Map(ordered.map((c) => [c, claim(c)]));

  const steps: Step<C>[] = [];
  const fresh: C[] = [];
  const notPassing: RecordFile[] = [];
  for (const c of candidates) {
    const before = matched.get(c);
    if (!c.passes) {
      if (before) notPassing.push(before);
      continue;
    }
    if (!before) {
      fresh.push(c);
      continue;
    }
    const outcome: Outcome =
      before.fingerprint !== c.fingerprint
        ? "re-edited"
        : on.force === true ||
            !forcedFrom(before.version, on.version(c, on.entry(c, before))) ||
            // A download's address carries its name, so a new name must go up too.
            copiesOf(path, on.entry(c, before)).some((k) => !on.hosted(k))
          ? "repaired"
          : before.name !== c.name
            ? "renamed"
            : stable(on.entry(c, before)) === stable(before)
              ? "same"
              : "details changed";
    steps.push({ outcome, n: before.n, candidate: c, before });
  }
  let next = record.next;
  for (const c of fresh.toSorted(
    (a, b) =>
      Number(!a.taken) - Number(!b.taken) ||
      (a.taken ?? "").localeCompare(b.taken ?? "") ||
      a.name.localeCompare(b.name),
  ))
    steps.push({ outcome: "new", n: next++, candidate: c });
  if (on.added !== true)
    for (const f of record.files)
      if (!used.has(f.n)) steps.push({ outcome: "missing", n: f.n, before: f });
  return {
    steps: steps.toSorted((a, b) => a.n - b.n),
    notPassing,
    leftOut: candidates.filter((c) => !c.passes).length,
  };
};

/** Whether an outcome sends web copies up. */
export const uploads = (outcome: Outcome): boolean =>
  outcome === "new" || outcome === "re-edited" || outcome === "repaired";

/** Whether an outcome changes the record. */
export const changes = (outcome: Outcome): boolean =>
  uploads(outcome) || outcome === "renamed" || outcome === "details changed";

/**
 * Which record a folder belongs to, when the run doesn't say: the one sharing the most of its
 * pictures, by pixels and then by name.
 *
 * @returns The item's page path, or undefined when no record shares a picture.
 */
export const matchItem = (
  records: readonly { readonly path: string; readonly record: MediaRecord }[],
  candidates: readonly Candidate[],
): string | undefined => {
  const prints = new Set(candidates.map((c) => c.fingerprint));
  const names = new Set(candidates.map((c) => c.name.toLowerCase()));
  const scored = records
    .map(({ path, record }) => ({
      path,
      score:
        2 * record.files.filter((f) => prints.has(f.fingerprint)).length +
        record.files.filter((f) => names.has(f.name.toLowerCase())).length,
    }))
    .filter((s) => s.score > 0)
    .toSorted((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return scored[0]?.path;
};
