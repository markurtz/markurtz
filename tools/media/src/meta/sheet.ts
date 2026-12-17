// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Bulk edits: a sheet has one row per picture (its paired files go with it), with the facts a fix
 * would give it and its guesses; the edited sheet plans the edits that write it back into the
 * files, previewed and logged like any other write. CSV or YAML.
 *
 * In a cell, blank leaves the fact alone, a single `-` clears it, and several tags are split by
 * `;`. Columns that are deleted are ignored, and so is `guess`.
 *
 * @module
 */

import { extname, relative, resolve } from "node:path";
import { parse as parseYaml, stringify as yamlText } from "yaml";
import type { ExifTool } from "../shared/exiftool.ts";
import { InputError } from "../shared/job.ts";
import { existing, withExifTool } from "../shared/run.ts";
import { parseRule, passes, type Rule } from "../sync/select.ts";
import { type EditPlan, type FileEdit, planEdits } from "./edit.ts";
import { type Planned, planFix, readFiles } from "./engine.ts";
import { type Fact, FACT_NAMES, factText } from "./facts.ts";
import { gather } from "./files.ts";
import { type FixInput, fixOptions } from "./fix.ts";
import { Gazetteer } from "./places.ts";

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
 * and write back with {@link planSheet}. A blank cell leaves a fact alone, a single `-` clears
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
      skipped,
    };
  });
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
 * Works out what an edited sheet would write into its files, as a plan to preview and then write
 * like any other edit. Every row is checked first: one bad cell and nothing is planned.
 *
 * @param text The sheet.
 * @param format CSV or YAML.
 * @param base The folder its file paths are from.
 * @param allowed Checks each file before it is read, giving the path to read or throwing.
 * @throws InputError naming every bad cell.
 */
export const planSheet = (
  tool: ExifTool,
  text: string,
  format: SheetFormat,
  base: string,
  allowed: (file: string) => string = (file) => file,
): Promise<EditPlan> => {
  const rows = readSheet(text, format);
  const edits: FileEdit[] = rows.map((row) => {
    const file = row["file"]?.trim() ?? "";
    const set: Partial<Record<Fact, string>> = {};
    const clear: Fact[] = [];
    for (const fact of EDITED) {
      const v = (row[fact] ?? "").trim();
      if (v === "-") clear.push(fact);
      else if (v !== "") set[fact] = v;
    }
    return {
      files: [file, ...(row["also"] ?? "").split(";")]
        .map((f) => f.trim())
        .filter((f) => f !== "")
        .map((f) => allowed(resolve(base, f))),
      set,
      clear,
    };
  });
  return planEdits(tool, edits, (n) => {
    const file = rows[n]?.["file"]?.trim();
    return file ? `row ${n + 2} (${file})` : `row ${n + 2}`;
  });
};
