// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Bulk edits: a sheet has one row per picture (its paired files go with it), with the facts a fix
 * would give it and its guesses; applying the edited sheet writes it back into the files. CSV or
 * YAML.
 *
 * In a cell, blank leaves the fact alone, a single `-` clears it, and several tags are split by
 * `;`. Columns that are deleted are ignored, and so is `guess`.
 *
 * @module
 */

import { extname, relative, resolve } from "node:path";
import { parse as parseYaml, stringify as yamlText } from "yaml";
import { InputError, type Job } from "../shared/job.ts";
import { existing, withExifTool } from "../shared/run.ts";
import { parseRule, passes, type Rule } from "../sync/select.ts";
import { finish, merged, type Planned, planFix, readFiles, shown, writePlan } from "./engine.ts";
import {
  type Fact,
  FACT_NAMES,
  type Facts,
  factText,
  isTagGroup,
  parseRelease,
  RELEASES,
  setFact,
} from "./facts.ts";
import { gather } from "./files.ts";
import { type FixInput, fixOptions, type FixResult, resultOf } from "./fix.ts";
import { ordered } from "./pairs.ts";
import { Gazetteer } from "./places.ts";
import { normalZone, parseStamp } from "./times.ts";

/** The sheet's columns, in order. */
export const COLUMNS = [
  "file",
  "guess",
  "taken",
  "zone",
  "town",
  "state",
  "country",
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
  "rating",
  "label",
  "also",
] as const;

/** The facts a sheet edits. */
const EDITED: readonly Fact[] = COLUMNS.filter((c): c is (typeof COLUMNS)[number] & Fact =>
  (FACT_NAMES as readonly string[]).includes(c),
);

/** One row: a column's name to its cell. */
export type SheetRow = Readonly<Record<string, string>>;

/** A CSV cell, quoted when it must be. */
const cell = (v: string): string =>
  /[",\n\r]|^\s|\s$/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;

/** Rows as CSV, with a header. */
export const toCsv = (rows: readonly SheetRow[]): string =>
  [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c] ?? "")).join(","))]
    .join("\n")
    .concat("\n");

/** CSV text as rows keyed by its header. */
export const fromCsv = (csv: string): SheetRow[] => {
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const body = csv.replace(/^\uFEFF/, "");
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i] as string;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i += 1;
      row.push(field);
      records.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    records.push(row);
  }
  const [header = [], ...lines] = records.filter((r) => r.some((f) => f.trim() !== ""));
  return lines.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ""])));
};

/** YAML text as rows: a list of maps, any value as text, a list joined by `; `. */
export const fromYaml = (source: string): SheetRow[] => {
  const data: unknown = parseYaml(source);
  if (!Array.isArray(data)) throw new Error("the sheet must be a list of rows");
  return data.map((r: unknown) =>
    Object.fromEntries(
      Object.entries((r ?? {}) as Record<string, unknown>).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.join("; ") : v === null || v === undefined ? "" : String(v),
      ]),
    ),
  );
};

/** Rows as YAML. */
export const toYaml = (rows: readonly SheetRow[]): string =>
  yamlText(rows.map((r) => Object.fromEntries(COLUMNS.map((c) => [c, r[c] ?? ""]))));

/** How a sheet is written: CSV or YAML. */
export type SheetFormat = "csv" | "yaml";

/** A sheet's format from its file name; any other extension is an error. */
export const formatOf = (file: string): SheetFormat => {
  const ext = extname(file).toLowerCase();
  if (ext === ".csv") return "csv";
  if (ext === ".yaml" || ext === ".yml") return "yaml";
  throw new InputError(`a sheet is .csv, .yaml or .yml, not "${file}"`);
};

/** The sheet rows for a plan, with paths from a folder. */
export const rowsFor = (planned: readonly Planned[], from: string): SheetRow[] =>
  planned.map((p) => {
    const [lead, ...rest] = p.unit.members;
    const facts = p.facts;
    const out: Record<string, string> = {
      file: relative(from, lead?.info.file ?? ""),
      guess: p.guesses.map((g) => `${g.facts.join(", ")}: ${g.reason}`).join("; "),
      also: rest.map((m) => relative(from, m.info.file)).join("; "),
    };
    for (const f of EDITED) out[f] = factText(facts, f);
    return out;
  });

/** A sheet of files' facts, made. */
export interface Sheet {
  readonly text: string;
  readonly rows: number;
  readonly items: number;
  readonly skipped: readonly string[];
}

/**
 * A sheet of files' facts, with the facts a fix would give them and its guesses, to edit in bulk
 * and write back with {@link applySheet}. A blank cell leaves a fact alone, a single `-` clears
 * it, and several tags are split by `;`.
 *
 * @param paths Files and folders.
 * @param input The fix whose results fill the sheet, and an optional select rule for its rows.
 * @param format CSV or YAML.
 * @param base The folder the sheet's file paths are written from.
 */
export const makeSheet = async (
  paths: readonly string[],
  input: FixInput & { readonly select?: string },
  format: SheetFormat,
  base: string,
): Promise<Sheet> => {
  const files = gather(existing(paths));
  let rule: Rule | undefined;
  try {
    rule = input.select === undefined ? undefined : parseRule(input.select);
  } catch (error) {
    throw new InputError((error as Error).message);
  }
  return withExifTool(async (tool) => {
    const gazetteer = new Gazetteer(tool);
    const options = await fixOptions(input, gazetteer);
    const { reads, skipped } = await readFiles(tool, files);
    const plan = await planFix(reads, options, gazetteer);
    const picked = plan.planned.filter((p) => !rule || passes(rule, p.facts));
    const rows = rowsFor(picked, base);
    return {
      text: format === "yaml" ? toYaml(rows) : toCsv(rows),
      rows: rows.length,
      items: plan.planned.length,
      skipped: skipped.map(shown),
    };
  });
};

/** A row's cell for a fact as the fact's value; nothing for a blank, "clear" for a `-`. */
const cellValue = (
  fact: Fact,
  raw: string,
): { clear: true } | { value: Facts[Fact]; zone?: string } | undefined => {
  const v = raw.trim();
  if (v === "") return undefined;
  if (v === "-") return { clear: true };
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
  if (fact === "release") {
    const release = parseRelease(v);
    if (!release) throw new Error(`release "${v}" is not one of ${RELEASES.join(", ")}`);
    return { value: release };
  }
  if (isTagGroup(fact))
    return {
      value: v
        .split(";")
        .map((t) => t.trim())
        .filter((t) => t !== ""),
    };
  return { value: v };
};

/** A sheet's text as rows. */
const readSheet = (text: string, format: SheetFormat): SheetRow[] => {
  try {
    return format === "yaml" ? fromYaml(text) : fromCsv(text);
  } catch (error) {
    throw new InputError(`can't read the sheet: ${(error as Error).message}`);
  }
};

/**
 * Writes an edited sheet back into its files. Every row is checked first: one bad cell and
 * nothing is written.
 *
 * @param text The sheet.
 * @param format CSV or YAML.
 * @param base The folder its file paths are from.
 * @throws InputError naming every bad cell.
 */
export const applySheet = async (
  text: string,
  format: SheetFormat,
  base: string,
  job: Job = {},
): Promise<FixResult> => {
  const rows = readSheet(text, format);
  const errors: string[] = [];
  const wanted = rows.map((row, n) => {
    const line = n + 2;
    const file = row["file"]?.trim();
    if (!file) errors.push(`row ${line}: no file`);
    const files = [file ?? "", ...(row["also"] ?? "").split(";")]
      .map((f) => f.trim())
      .filter((f) => f !== "")
      .map((f) => resolve(base, f));
    const edits = new Map<Fact, NonNullable<ReturnType<typeof cellValue>>>();
    for (const fact of EDITED) {
      try {
        const v = cellValue(fact, row[fact] ?? "");
        if (v) edits.set(fact, v);
      } catch (error) {
        errors.push(`row ${line} (${file ?? "?"}): ${(error as Error).message}`);
      }
    }
    return { files, edits };
  });
  if (errors.length) throw new InputError(errors.join("\n"));
  return withExifTool(async (tool) => {
    const all = [...new Set(wanted.flatMap((w) => w.files))];
    const { reads, skipped } = await readFiles(tool, all);
    const byFile = new Map(reads.map((r) => [r.info.file, r]));
    const planned: Planned[] = wanted.flatMap((w) => {
      const members = ordered(
        w.files.flatMap((f) =>
          byFile.has(f) ? [byFile.get(f) as NonNullable<ReturnType<typeof byFile.get>>] : [],
        ),
      );
      if (!members.length) return [];
      const unit = { members, why: [] };
      const facts = merged(unit);
      const cleared = new Set<Fact>();
      for (const [fact, edit] of w.edits) {
        if ("clear" in edit) {
          delete (facts as Partial<Facts>)[fact];
          if (isTagGroup(fact)) facts[fact] = [];
          cleared.add(fact);
        } else {
          setFact(facts, fact, edit.value);
          if (edit.zone && !w.edits.has("zone")) facts.zone = edit.zone;
        }
      }
      return [{ unit, facts, guesses: [], cleared }];
    });
    const plan = finish(planned, [], new Set(EDITED), false);
    const dryRun = job.dryRun === true;
    const { written, failed } = dryRun
      ? { written: 0, failed: [] }
      : await writePlan(tool, plan, false, job);
    return resultOf(plan, { files: all.length, skipped, dryRun, failed, written });
  });
};
