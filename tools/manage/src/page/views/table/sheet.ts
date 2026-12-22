// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The table's rows as a sheet, out and back in: CSV or YAML, one row a picture, its name first.
 * What comes back in becomes changes, never a write: the review shows them first.
 *
 * @module
 */

import { parse, stringify } from "yaml";

/** A sheet's row: each column's text, by its name. */
export type SheetRow = Readonly<Record<string, string>>;

/** A sheet's kind, by its file's ending. */
export type SheetKind = "csv" | "yaml";

/** What a spreadsheet would read as a formula, at a cell's start: a zone's sign among them. */
const FORMULA = /^[=+\-@\t\r]/;

/** A plain number, a negative latitude say: a spreadsheet keeps it as it is. */
const NUMBER = /^-?\d+(\.\d+)?$/;

/** A cell given an apostrophe when written: the apostrophe and what it kept from a spreadsheet. */
const ESCAPED = /^'[=+\-@\t\r']/;

/**
 * One CSV field, quoted where it must be. One a spreadsheet would take for a formula (a zone like
 * -03:00, or a caption starting with =) starts with an apostrophe, which keeps it text there and
 * comes off again when the sheet is read back; so does one that itself starts with an apostrophe
 * before such a sign, so that it reads back whole.
 */
const field = (cell: string): string => {
  const text = (FORMULA.test(cell) && !NUMBER.test(cell)) || ESCAPED.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text;
};

/** A cell read back: without the apostrophe it was given when written. */
const unfield = (cell: string): string => (ESCAPED.test(cell) ? cell.slice(1) : cell);

/** A byte-order mark: tells a spreadsheet the CSV is UTF-8, so names with accents read right. */
const BOM = "\uFEFF";

/** Rows as CSV, with a heading row of the columns given, marked as UTF-8. */
export const toCsv = (columns: readonly string[], rows: readonly SheetRow[]): string =>
  `${BOM}${[columns, ...rows.map((r) => columns.map((c) => r[c] ?? ""))]
    .map((line) => line.map(field).join(","))
    .join("\r\n")}\r\n`;

/** Rows as YAML: a list of each row's columns, those given, in their order. */
export const toYaml = (columns: readonly string[], rows: readonly SheetRow[]): string =>
  stringify(rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? ""]))));

/** CSV's cells, line by line: quoted fields may hold commas, quotes and line breaks. */
const cellsOf = (csv: string): string[][] => {
  const lines: string[][] = [];
  let line: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < csv.length; i += 1) {
    const ch = csv[i] as string;
    if (quoted) {
      if (ch === '"' && csv[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      line.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && csv[i + 1] === "\n") i += 1;
      line.push(cell);
      lines.push(line);
      line = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || line.length) lines.push([...line, cell]);
  return lines.filter((l) => l.some((c) => c.trim()));
};

/**
 * A sheet's rows.
 *
 * @throws Error when it can't be read: YAML that isn't a list of rows, CSV with no heading.
 */
export const readSheet = (text: string, kind: SheetKind): SheetRow[] => {
  if (kind === "csv") {
    const [head, ...rows] = cellsOf(text.startsWith(BOM) ? text.slice(1) : text);
    if (!head) throw new Error("the sheet is empty");
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), unfield(r[i] ?? "")])));
  }
  const got: unknown = parse(text);
  if (!Array.isArray(got) || !got.every((r) => typeof r === "object" && r !== null))
    throw new Error("the sheet isn't a list of rows");
  return got.map((r: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.join("; ") : v === null || v === undefined ? "" : String(v),
      ]),
    ),
  );
};

/** A sheet's kind by its file name, or none for one the table doesn't read. */
export const kindOf = (name: string): SheetKind | undefined =>
  /\.csv$/i.test(name) ? "csv" : /\.ya?ml$/i.test(name) ? "yaml" : undefined;
