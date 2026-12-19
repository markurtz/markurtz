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
import { InputError } from "../shared/job.ts";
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
 * @param word The page path; slashes at either end are ignored.
 * @throws InputError when it is not an item's page path.
 */
export const itemOf = (word: string): Item => {
  const at = parseItemPath(word);
  if (!at)
    throw new InputError(
      `"${word}" is not an item's page path: use ${ITEM_KINDS.map((k) => `${ITEMS[k].folder}/<name>`).join(", ")}`,
    );
  return { ...at, path: `${ITEMS[at.kind].folder}/${at.slug}` };
};

/**
 * An item and its record.
 *
 * @throws InputError when the path names no item, or the item has no record.
 */
export const recordOf = (word: string): { item: Item; record: MediaRecord } => {
  const item = itemOf(word);
  const record = readRecord(item.path);
  if (!record) throw new InputError(`${item.path} has no record yet`);
  return { item, record };
};

/** A record's file, in the site. */
export const recordPath = (path: string): string => join(siteDir(), recordFile(path));

/** A record file that doesn't hold a valid record: which file, and each thing wrong with it. */
export class RecordError extends Error {
  readonly file: string;
  readonly issues: readonly { readonly at: string; readonly message: string }[];

  constructor(file: string, issues: readonly { readonly at: string; readonly message: string }[]) {
    super(
      `${file} is not a valid record: ${issues.map((i) => `${i.at}: ${i.message}`).join("; ")}`,
    );
    this.file = file;
    this.issues = issues;
  }

  /** The first thing wrong, short: where, and the message up to its details. */
  get short(): string {
    const first = this.issues[0];
    const more = this.issues.length - 1;
    const head = first ? `${first.at}: ${first.message.split(":")[0]}` : "unreadable";
    return more > 0 ? `${head}, and ${more} more` : head;
  }
}

/** Why a record couldn't be read, short: for a bad file, the file and the first thing wrong. */
export const whyUnread = (error: unknown): string =>
  error instanceof RecordError
    ? `its record file can't be read (${error.file}, ${error.short})`
    : (error as Error).message;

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
    throw new RecordError(
      recordFile(path),
      checked.error.issues.map((i) => ({ at: i.path.join(".") || "the file", message: i.message })),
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
  return `# ${path}: its files and history, written by the media app.\n${quoteAmbiguous(new Document(ordered)).toString({ lineWidth: 0 })}`;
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
export const allRecords = (): { path: string; record: MediaRecord }[] =>
  recordPaths().map((path) => ({ path, record: readRecord(path) as MediaRecord }));

/** Every record's item path, in order. */
const recordPaths = (): string[] => {
  const dir = join(siteDir(), RECORDS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => relative(dir, join(dir, f)).replace(/\.yaml$/, ""))
    .toSorted();
};

/**
 * Every record that reads, and why each other one doesn't: for what lists or checks albums, so
 * one broken record leaves the rest standing. Sync reads with {@link allRecords}, which stops.
 */
export const readableRecords = (): {
  records: { path: string; record: MediaRecord }[];
  broken: { path: string; reason: string }[];
} => {
  const records: { path: string; record: MediaRecord }[] = [];
  const broken: { path: string; reason: string }[] = [];
  for (const path of recordPaths())
    try {
      records.push({ path, record: readRecord(path) as MediaRecord });
    } catch (error) {
      broken.push({ path, reason: whyUnread(error) });
    }
  return { records, broken };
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
 * @param command What ran it, such as `media app: sync`.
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
