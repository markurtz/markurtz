// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reading and writing items' media records: one YAML file per item at
 * `src/content/media/<page path>.yaml` in the site, checked with the same schema the site reads
 * them with. Every change adds a run to the record's history, newest first.
 *
 * @module
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { Document, parse, visit, type Node } from "yaml";
import {
  ITEMS,
  ITEM_KINDS,
  parseItemPath,
  RECORDS_DIR,
  recordFile,
  recordSchema,
  type ItemKind,
  type MediaRecord,
  type Run,
} from "@markurtz/media-contract/records";
import { UsageError } from "../shared/args.ts";
import { siteDir } from "../shared/site.ts";

/** An item: its kind, short name and page path. */
export interface Item {
  readonly kind: ItemKind;
  readonly slug: string;
  readonly path: string;
}

/**
 * The item a page path names, such as `studio/albums/antarctica`.
 *
 * @param word The page path, as typed; slashes at either end are ignored.
 * @param hint The help to point at when it names no item.
 * @throws UsageError when it is not an item's page path.
 */
export const itemOf = (word: string | undefined, hint: string): Item => {
  const at = word === undefined ? undefined : parseItemPath(word);
  if (!at)
    throw new UsageError(
      word === undefined
        ? "name the item by its page path, such as studio/albums/antarctica"
        : `"${word}" is not an item's page path: use ${ITEM_KINDS.map((k) => `${ITEMS[k].folder}/<name>`).join(", ")}`,
      hint,
    );
  return { ...at, path: `${ITEMS[at.kind].folder}/${at.slug}` };
};

/** A record's file, in the site. */
export const recordPath = (path: string): string => join(siteDir(), recordFile(path));

/**
 * One item's record, checked.
 *
 * @returns The record, or undefined when the item has none yet.
 * @throws When the file does not hold a valid record, naming it.
 */
export const readRecord = (path: string): MediaRecord | undefined => {
  const file = recordPath(path);
  if (!existsSync(file)) return undefined;
  const checked = recordSchema.safeParse(parse(readFileSync(file, "utf8")));
  if (!checked.success)
    throw new Error(
      `${recordFile(path)} is not a valid record: ${checked.error.issues
        .map((i) => `${i.path.join(".") || "the file"}: ${i.message}`)
        .join("; ")}`,
    );
  return checked.data;
};

/** Text the site's YAML reader (Astro's, which reads timestamps) would take for a date unless quoted. */
const AMBIGUOUS = /^\d{4}-\d{1,2}-\d{1,2}(?:[Tt ]|$)/;

/**
 * Quotes every text in a node that the site's reader would read as a date, so a capture time
 * stays text.
 */
export const quoteAmbiguous = <T extends Node | Document>(node: T): T => {
  visit(node, {
    Scalar(_key, s) {
      if (typeof s.value === "string" && AMBIGUOUS.test(s.value)) s.type = "QUOTE_DOUBLE";
    },
  });
  return node;
};

/** The order a record's fields are written in, so files diff cleanly. */
const FIELDS = [
  "kind",
  "draft",
  "cover",
  "order",
  "list",
  "select",
  "names",
  "next",
  "files",
  "runs",
] as const;

/** A record as YAML, its fields in their order, after a line saying what writes it. */
export const recordText = (path: string, r: MediaRecord): string => {
  const ordered = Object.fromEntries(
    FIELDS.filter((k) => r[k] !== undefined && !(k === "order" && r.order === "time")).map((k) => [
      k,
      r[k],
    ]),
  );
  return `# ${path}: its files and history, written by the media command (media catalog, media sync).\n${quoteAmbiguous(new Document(ordered)).toString({ lineWidth: 0 })}`;
};

/** Writes one item's record, checked first. */
export const writeRecord = (path: string, r: MediaRecord): void => {
  const checked = recordSchema.parse(r);
  const file = recordPath(path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, recordText(path, checked));
};

/** Moves one item's record to a new page path. */
export const moveRecord = (from: string, to: string, r: MediaRecord): void => {
  writeRecord(to, r);
  rmSync(recordPath(from));
};

/** Every record, by page path, sorted. */
export const allRecords = (): { path: string; record: MediaRecord }[] => {
  const dir = join(siteDir(), RECORDS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => relative(dir, join(dir, f)).replace(/\.yaml$/, ""))
    .toSorted()
    .map((path) => ({ path, record: readRecord(path) as MediaRecord }));
};

/** A new record for an item with no files yet. */
export const emptyRecord = (kind: ItemKind, draft: boolean): MediaRecord => ({
  kind,
  ...(draft ? { draft: true as const } : {}),
  order: "time",
  next: 1,
  files: [],
  runs: [],
});

/**
 * A record with one more run in its history, newest first.
 *
 * @param r The record.
 * @param command The command as typed.
 * @param notes What changed, one line each.
 * @param at When, for the tests; now otherwise.
 */
export const withRun = (
  r: MediaRecord,
  command: string,
  notes: readonly string[],
  at: Date = new Date(),
): MediaRecord => {
  const run: Run = {
    at: `${at.toISOString().slice(0, 19)}Z`,
    command,
    ...(notes.length ? { notes: [...notes] } : {}),
  };
  return { ...r, runs: [run, ...r.runs] };
};
