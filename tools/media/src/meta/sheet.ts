// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Bulk edits: `media meta sheet <files or folders…> -o edits.csv` writes one row per picture
 * (its paired files go with it), with the facts fix would give it and its guesses;
 * `media meta apply edits.csv` writes the sheet back into the files. CSV or YAML, by the
 * file's extension.
 *
 * In a cell, blank leaves the fact alone, a single `-` clears it, and several tags are split by
 * `;`. Columns that are deleted are ignored, and so is `guess`.
 *
 * @module
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { parse as parseYaml, stringify as yamlText } from "yaml";
import { type Command, UsageError } from "../shared/args.ts";
import type { Output } from "../shared/output.ts";
import { EXIT } from "../shared/output.ts";
import { type Flags, paths, text, withExifTool } from "../shared/run.ts";
import { passes, ruleFromFlags, SELECT_FLAGS } from "../sync/select.ts";
import { finish, merged, type Planned, planFix, readFiles, writePlan } from "./engine.ts";
import {
  type Fact,
  FACT_NAMES,
  type Facts,
  factText,
  isTagGroup,
  RELEASES,
  setFact,
} from "./facts.ts";
import { gather } from "./files.ts";
import { FILL_FLAGS, fillOptions, listsFor, report } from "./fix.ts";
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

/** Whether a sheet path is YAML (else CSV); any other extension is an error. */
const yamlPath = (file: string, hint: string): boolean => {
  const ext = extname(file).toLowerCase();
  if (ext === ".csv") return false;
  if (ext === ".yaml" || ext === ".yml") return true;
  throw new UsageError(`a sheet is .csv, .yaml or .yml, not "${file}"`, hint);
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

const SHEET_HINT = "media meta sheet --help";
const APPLY_HINT = "media meta apply --help";

export const sheetCommand: Command = {
  name: "sheet",
  summary: "Write a sheet of files' facts (with fix's guesses) to edit in bulk",
  usage: "<files or folders…> [-o edits.csv|edits.yaml]",
  flags: {
    out: {
      value: "file",
      short: "o",
      help: "Write the sheet here (.csv, .yaml or .yml); CSV on stdout without it",
    },
    ...FILL_FLAGS,
    ...SELECT_FLAGS,
  },
  more: [
    "Edit the sheet, then write it back with `media meta apply <sheet>`.",
    "A blank cell leaves a fact alone, a single - clears it, and several tags are split by ;.",
  ],
  run: (ctx) => {
    const files = gather(paths(ctx.words, SHEET_HINT));
    const out = text(ctx.flags, "out");
    const yaml = out === undefined ? false : yamlPath(out, SHEET_HINT);
    let rule: ReturnType<typeof ruleFromFlags>;
    try {
      rule = ruleFromFlags(ctx.flags);
    } catch (error) {
      throw new UsageError((error as Error).message, SHEET_HINT);
    }
    return withExifTool(async (tool) => {
      const gazetteer = new Gazetteer(tool);
      const options = await fillOptions(ctx.flags, gazetteer, SHEET_HINT);
      const { reads, skipped } = await readFiles(tool, files);
      const plan = await planFix(reads, options, gazetteer);
      const picked = plan.planned.filter((p) => !rule || passes(rule, p.facts));
      const rows = rowsFor(picked, out === undefined ? process.cwd() : dirname(resolve(out)));
      const body = yaml ? toYaml(rows) : toCsv(rows);
      if (out === undefined) {
        process.stdout.write(body);
      } else {
        writeFileSync(out, body);
        ctx.output.summary(
          `media meta sheet: ${rows.length} of ${plan.planned.length} items to ${out}${skipped.length ? `; ${skipped.length} files meta doesn't read` : ""}`,
        );
        ctx.output.result({ sheet: out, rows: rows.length, items: plan.planned.length });
      }
      return EXIT.ok;
    });
  },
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
    const release = RELEASES.find((r) => r === v.toLowerCase());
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

/** Reads a sheet file into rows. */
const readSheet = (file: string, hint: string): SheetRow[] => {
  const yaml = yamlPath(file, hint);
  const body = readFileSync(file, "utf8");
  try {
    return yaml ? fromYaml(body) : fromCsv(body);
  } catch (error) {
    throw new UsageError(`can't read the sheet ${file}: ${(error as Error).message}`, hint);
  }
};

/** Writes a sheet back into its files. */
const applySheet = async (sheet: string, flags: Flags, output: Output): Promise<number> => {
  const rows = readSheet(sheet, APPLY_HINT);
  const base = dirname(resolve(sheet));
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
  if (errors.length) {
    for (const e of errors) output.error(e);
    output.error("Nothing was written. Fix the sheet and run apply again.");
    return EXIT.failed;
  }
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
    const dryRun = flags["dry-run"] === true;
    const lists = listsFor(flags, dryRun, APPLY_HINT);
    const { written, failed } = dryRun
      ? { written: 0, failed: [] }
      : await writePlan(tool, plan, false, output.progress(plan.writes.length, "writing"));
    report(output, "apply", plan, { files: all.length, skipped, dryRun, failed, written, lists });
    return failed.length ? EXIT.failed : EXIT.ok;
  });
};

export const applyCommand: Command = {
  name: "apply",
  summary: "Write an edited sheet back into its files",
  usage: "<sheet>",
  flags: {
    list: { value: "changes", help: "Print the changes in full after the summary" },
  },
  run: (ctx) => {
    const [sheet] = paths(ctx.words, APPLY_HINT, "sheet");
    if (ctx.words.length > 1) throw new UsageError("apply takes one sheet", APPLY_HINT);
    return applySheet(sheet as string, ctx.flags, ctx.output);
  },
};
