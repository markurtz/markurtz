// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reading and writing items' media records: one YAML file per item, `media.yaml` in its page
 * folder in the site (`src/content/<page path>/media.yaml`, a hosted post's folder with its month
 * in front), checked with the same schema the site reads them with. Every change adds a run to
 * the record's history, newest first; the record keeps only the last few, and a sync's full run,
 * with each file's outcome, goes to the run log on this machine instead.
 *
 * A sync that sends many files keeps each file's entry in a journal on this machine as it goes,
 * one line a file, and writes the record now and then and at its end: a record of thousands of
 * files rewritten after every file made a big album's first sync slow down as it went. A sync
 * that stops leaves its journal, and the next read of the record folds it in, so nothing already
 * sent goes again; over a record another writer changed since, only the files it lacks. A write
 * from such a read empties the journal; a sync's own write while it sends takes away only the
 * lines that write holds.
 *
 * A record is parsed once while its file is unchanged: every read after that answers from memory.
 *
 * @module
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { Document, parse, visit, type Node } from "yaml";
import {
  ITEM_KINDS,
  ITEMS,
  parseItemPath,
  folderOfRecord,
  itemPath,
  pathOfFolder,
  recordFile,
  recordFileSchema,
  recordSchema,
  type ItemKind,
  type MediaRecord,
  type RecordFile,
  type Run,
} from "@markurtz/media-contract/records";
import { refuseInDev } from "../shared/dev.ts";
import { InputError } from "../shared/job.ts";
import { contentDir, siteDir } from "../shared/site.ts";
import { writeYaml, writeYamlAsync } from "../shared/yaml.ts";
import { holdUnlisted } from "./labels.ts";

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
      `"${word}" is not an item's page path: use ${ITEM_KINDS.map((k) => itemPath(k, "<name>")).join(", ")}`,
    );
  return { ...at, path: itemPath(at.kind, at.slug) };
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

/** Where hosted posts' folders are, in the content folder. */
const POSTS_DIR = ITEMS.post.folder;

/**
 * The folder in the content folder that holds an item's page document and record: its page path,
 * but a hosted post's folder has its month in front (`blog/posts/<yyyy-mm>-<slug>`).
 */
export const pageFolder = (path: string): string => {
  const kind = parseItemPath(path)?.kind;
  // Home's folder is the content folder itself.
  if (kind === "home") return "";
  if (kind !== "post") return path;
  const dir = join(contentDir(), POSTS_DIR);
  const dated = existsSync(dir)
    ? readdirSync(dir)
        .toSorted()
        .find((f) => !f.startsWith("_") && pathOfFolder(`${POSTS_DIR}/${f}`) === path)
    : undefined;
  return dated ? `${POSTS_DIR}/${dated}` : path;
};

/** A record's file, in the site. */
export const recordPath = (path: string): string => join(siteDir(), recordFile(pageFolder(path)));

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
    ? `can't read its record file (${error.file}: ${error.short})`
    : (error as Error).message;

/**
 * The folder this machine keeps the Site manager's state in, never committed: the local
 * settings' folder (`MANAGE_LOCAL`'s, for the tests), else `tools/manage/.local`.
 */
export const localDir = (): string => {
  const own = process.env["MANAGE_LOCAL"];
  return own ? dirname(own) : resolve(import.meta.dirname, "../../.local");
};

/** A record file's own name in a folder of this machine's: one site's record never takes another's. */
const nameOfRecord = (file: string): string =>
  createHash("sha256").update(file).digest("hex").slice(0, 24);

/** Where a record's journal files are kept, by the record file's own name. */
const journalStem = (path: string): string =>
  join(localDir(), "sync", nameOfRecord(recordPath(path)));

/** The journal a sync keeps of a record's files as it sends them: the part being added to. */
export const journalFile = (path: string): string => `${journalStem(path)}.jsonl`;

/**
 * What the record file held when its journal began, as a hash ("none" for no file): a journal
 * is folded in whole only over that record, so a change made since by another writer stands.
 */
const journalBase = (path: string): string => `${journalStem(path)}.base`;

/** A record file's contents as a hash, or "none" when there is no file. */
const recordHash = (file: string): string =>
  existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : "none";

/**
 * Every part of a record's journal, oldest first: those set aside for a write still landing
 * (`<stem>.<n>.jsonl`), then the one being added to.
 */
const journalParts = (path: string): string[] => {
  const stem = journalStem(path);
  const dir = dirname(stem);
  if (!existsSync(dir)) return [];
  const own = `${basename(stem)}.`;
  const aside = readdirSync(dir)
    .filter((f) => f.startsWith(own) && /^\d+\.jsonl$/.test(f.slice(own.length)))
    // Each part's number is a time of the same length, so they sort as text.
    .toSorted()
    .map((f) => join(dir, f));
  return [...aside, journalFile(path)].filter((f) => existsSync(f));
};

/** A journal part's files, in the order sent; a line cut short is passed by. */
const partFiles = (file: string): RecordFile[] =>
  readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => {
      if (!line.trim()) return [];
      try {
        const got = recordFileSchema.safeParse(JSON.parse(line));
        return got.success ? [got.data] : [];
      } catch {
        // The last line of a sync that stopped as it wrote.
        return [];
      }
    });

/**
 * The files a sync's journal holds that a read folds in. Over the record the journal began with,
 * all of them; over a record another writer changed since, only files the record doesn't have
 * yet, so nothing it changed is put back.
 */
const journalled = (path: string, record: MediaRecord | undefined): RecordFile[] => {
  const parts = journalParts(path);
  if (!parts.length) return [];
  const sent = parts.flatMap(partFiles);
  const base = existsSync(journalBase(path)) ? readFileSync(journalBase(path), "utf8") : undefined;
  if (base === recordHash(recordPath(path))) return sent;
  const has = new Set(record?.files.map((f) => f.n));
  return sent.filter((f) => !has.has(f.n));
};

/** Puts a file into a record by its number, keeping the files in number order. */
export const withFile = (r: MediaRecord, f: RecordFile): MediaRecord => ({
  ...r,
  files: [...r.files.filter((x) => x.n !== f.n), f].toSorted((a, b) => a.n - b.n),
  next: Math.max(r.next, f.n + 1),
});

/**
 * Keeps one file's new entry in its record's journal, for {@link readRecord} to fold in until the
 * record is next written.
 */
export const journalFileEntry = (path: string, f: RecordFile): void => {
  const file = journalFile(path);
  mkdirSync(dirname(file), { recursive: true });
  // A new journal notes the record it begins over, whatever an earlier one left.
  if (!existsSync(journalBase(path)) || !journalParts(path).length)
    writeFileSync(journalBase(path), recordHash(recordPath(path)));
  appendFileSync(file, `${JSON.stringify(f)}\n`);
};

let asides = 0;

/**
 * Sets the journal being added to aside for a write of the record that holds its files: the
 * files journalled from now on go to a new part, which that write leaves in place.
 *
 * @returns The part set aside, for {@link writeRecordAsync} to take away once its write lands;
 *   none when nothing was journalled.
 */
export const setJournalAside = (path: string): string | undefined => {
  const file = journalFile(path);
  if (!existsSync(file)) return undefined;
  asides += 1;
  const aside = `${journalStem(path)}.${Date.now() * 1000 + (asides % 1000)}.jsonl`;
  renameSync(file, aside);
  return aside;
};

/** What a record file was parsed as, by its contents' hash: one parse while the file is unchanged. */
const parsed = new Map<string, { hash: string; record: MediaRecord }>();

/** Freezes a record all through, so one kept for every reader can't be changed by one of them. */
const frozen = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) frozen(v);
    Object.freeze(value);
  }
  return value;
};

/** One record file, parsed and checked: from memory while the file is unchanged. */
const parseRecord = (path: string, file: string): MediaRecord => {
  const bytes = readFileSync(file);
  // Hashing the file is far quicker than parsing and checking it.
  const hash = createHash("sha256").update(bytes).digest("hex");
  const hit = parsed.get(file);
  if (hit?.hash === hash) return hit.record;
  const checked = recordSchema.safeParse(parse(bytes.toString("utf8")));
  if (!checked.success)
    throw new RecordError(
      recordFile(pageFolder(path)),
      checked.error.issues.map((i) => ({ at: i.path.join(".") || "the file", message: i.message })),
    );
  const record = frozen(checked.data);
  parsed.set(file, { hash, record });
  return record;
};

/**
 * One item's record, checked, with the files a stopped sync's journal holds folded in.
 *
 * @returns The record, or undefined when the item has none yet.
 * @throws When the file does not hold a valid record, naming it.
 */
export const readRecord = (path: string): MediaRecord | undefined => {
  const file = recordPath(path);
  const record = existsSync(file) ? parseRecord(path, file) : undefined;
  const sent = journalled(path, record);
  if (!sent.length) return record;
  return sent.reduce(withFile, record ?? emptyRecord(itemOf(path).kind, false));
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
  return `# ${path}: its files and history, written by the Site manager.\n${quoteAmbiguous(new Document(ordered)).toString({ lineWidth: 0 })}`;
};

/** The record on disk, to compare a write with; none when it is missing or can't be read. */
const onDisk = (path: string): MediaRecord | undefined => {
  try {
    return readRecord(path);
  } catch {
    return undefined;
  }
};

/**
 * A record checked, its file made ready to write.
 *
 * @param was The record it replaces, to tell the tags it adds; the one on disk when left out.
 */
const toWrite = (
  path: string,
  r: MediaRecord,
  was = onDisk(path),
): { file: string; text: string } => {
  refuseInDev(`writing ${path}'s record`);
  // A select rule older records kept is read and left out: what goes is the ticked list now.
  const { select: _select, ...rest } = r;
  // A tag it adds that the site's lists lack is held off the record as a suggestion, so the
  // site still builds.
  const checked = recordSchema.parse(holdUnlisted(rest, was));
  const file = recordPath(path);
  mkdirSync(dirname(file), { recursive: true });
  return { file, text: recordText(path, checked) };
};

/** Once a record is written from a read that folded its journal in, the journal's files are in it. */
const written = (path: string): void => {
  for (const part of journalParts(path)) rmSync(part, { force: true });
  rmSync(journalBase(path), { force: true });
};

/**
 * Writes one item's record, checked first, and empties its journal.
 *
 * @param was The record it replaces, to tell the tags it adds; the one on disk when left out.
 */
export const writeRecord = (path: string, r: MediaRecord, was = onDisk(path)): void => {
  const { file, text } = toWrite(path, r, was);
  writeYaml(file, text);
  written(path);
};

/**
 * Writes one item's record as {@link writeRecord} does, its formatter run beside the server, so
 * the app and the dev site go on answering while a big record is laid out.
 *
 * @param aside A sync's write while it goes on sending: the journal part set aside for it
 *   ({@link setJournalAside}), which is all this write takes away; the files journalled while it
 *   was written stay journalled. Without one, the whole journal goes.
 */
export const writeRecordAsync = async (
  path: string,
  r: MediaRecord,
  aside?: string | null,
): Promise<void> => {
  const { file, text } = toWrite(path, r);
  const out = await writeYamlAsync(file, text);
  if (aside === undefined) return written(path);
  if (aside !== null) rmSync(aside, { force: true });
  // Nothing journalled while it was written: the journal is done with.
  if (!journalParts(path).length) return rmSync(journalBase(path), { force: true });
  // The journal goes on over the record just written.
  mkdirSync(dirname(journalBase(path)), { recursive: true });
  writeFileSync(journalBase(path), createHash("sha256").update(out).digest("hex"));
};

/**
 * Moves one item's record to a new page path, and takes away the old folder once nothing else is
 * in it. An item whose page folder moved has its record there already.
 */
export const moveRecord = (from: string, to: string, r: MediaRecord): void => {
  const old = recordPath(from);
  writeRecord(to, r, onDisk(from));
  if (old === recordPath(to)) return;
  rmSync(old, { force: true });
  if (existsSync(dirname(old)) && !readdirSync(dirname(old)).length) rmdirSync(dirname(old));
};

/** Every record, by page path, sorted. */
export const allRecords = (): { path: string; record: MediaRecord }[] =>
  recordPaths().map((path) => ({ path, record: readRecord(path) as MediaRecord }));

/** Every record's item path, in order: each `media.yaml` in a page folder. */
const recordPaths = (): string[] => {
  const dir = contentDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((f) => f.split(sep).join("/"))
    .flatMap((f) => {
      const folder = folderOfRecord(f);
      return folder === undefined ? [] : [pathOfFolder(folder)];
    })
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

/**
 * Every record that can be read, for work on one item: a broken record of another item is left
 * out, so it stops only its own item's work, and the item's own record is read as it is.
 *
 * @throws When the item's own record can't be read, with why.
 */
export const recordsBeside = (own?: string): { path: string; record: MediaRecord }[] => {
  const { records, broken } = readableRecords();
  const mine = broken.find((b) => b.path === own);
  if (mine) throw new InputError(`${mine.path}'s media.yaml can't be read: ${mine.reason}`);
  return records;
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

/** How many runs a record keeps: the newest. Each sync's full run is in the run log. */
export const RUNS_KEPT = 10;

/**
 * A record with one more run in its history, newest first, keeping the last {@link RUNS_KEPT}.
 * A run kept in the record says what it did in counts and notes; each file's outcome, which an
 * older record kept on its runs, is left out of them.
 *
 * @param r The record.
 * @param command What ran it, such as `Site manager: sync`.
 * @param notes What changed, one line each.
 * @param at When, for the tests; now otherwise.
 */
export const withRun = (
  r: MediaRecord,
  command: string,
  notes: readonly string[],
  at: Date = new Date(),
  counts?: Run["counts"],
): MediaRecord => {
  const run: Run = {
    at: `${at.toISOString().slice(0, 19)}Z`,
    command,
    ...(counts && Object.keys(counts).length ? { counts } : {}),
    ...(notes.length ? { notes: [...notes] } : {}),
  };
  const older = r.runs.slice(0, RUNS_KEPT - 1).map(({ files: _files, ...kept }) => kept);
  return { ...r, runs: [run, ...older] };
};

/**
 * Forgets what this machine keeps of an item's record once the item is gone: the journal of a
 * sync that stopped, and its run log. A new item at the same address then starts with neither.
 */
export const forgetRecord = (path: string): void => {
  written(path);
  rmSync(runLogFile(path), { force: true });
};

/** An item's run log moved to its new address, when the item is renamed. */
export const moveRunLog = (from: string, to: string): void => {
  if (existsSync(runLogFile(from))) renameSync(runLogFile(from), runLogFile(to));
};

/** An item's run log: every run of sync that changed its record, in full, on this machine. */
export const runLogFile = (path: string): string =>
  join(localDir(), "history", "runs", `${encodeURIComponent(path)}.jsonl`);

/** Keeps a run, in full, in its item's run log. */
export const logRun = (path: string, run: Run): void => {
  const file = runLogFile(path);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify({ item: path, ...run })}\n`);
};
