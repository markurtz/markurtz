// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Changing items: records and items' files only, uploading nothing. An item's title and summary,
 * its cover, its files' order, captions, alt text and tags, and its short name;
 * and switching a whole item, or single files, on and off the site.
 *
 * @module
 */

import { existsSync } from "node:fs";
import {
  fileNumber,
  ORDERS,
  SLUG,
  TAG_GROUPS,
  itemPath,
  PAGE_NAME,
  recordSchema,
  type MediaRecord,
  type RecordFile,
  type TagGroup,
} from "@markurtz/media-contract/records";
import { tagLeaf, unreleased } from "@markurtz/media-contract/tags";
import { parseTags } from "../meta/tags.ts";
import { refuseInDev } from "../shared/dev.ts";
import { byOf, InputError, type Job } from "../shared/job.ts";
import { andList } from "../shared/words.ts";
import {
  editFacts,
  itemFileOf,
  readFacts,
  renamedFolder,
  renameItemFile,
  summaryField,
} from "./items.ts";
import { learnTags } from "./labels.ts";
import {
  forgetRecord,
  moveRecord,
  moveRunLog,
  readRecord,
  recordOf,
  withRun,
  writeRecord,
  type Item,
} from "./records.ts";
import { moveTicked } from "../sync/ticked.ts";

/** How new tags join a file's own. */
export const TAG_MODES = ["add", "keep", "replace"] as const;

/**
 * An item, its record, and file numbers checked against it.
 *
 * @throws InputError for an item with no record, or a number it has no file for.
 */
export const target = (
  path: string,
  numbers: readonly number[] = [],
): { item: Item; record: MediaRecord; numbers: number[] } => {
  const { item, record } = recordOf(path);
  for (const n of numbers)
    if (!record.files.some((f) => f.n === n))
      throw new InputError(
        `${item.path} has no file ${n}: its files are ${record.files.map((f) => fileNumber(f.n)).join(" ") || "none yet"}`,
      );
  return { item, record, numbers: [...numbers] };
};

/** Each file of a record, changed where it is one of the numbers (every file when none). */
const eachFile = (
  record: MediaRecord,
  numbers: readonly number[],
  change: (f: RecordFile) => RecordFile,
): RecordFile[] =>
  record.files.map((f) => (numbers.length === 0 || numbers.includes(f.n) ? change(f) : f));

/** The numbers as people read them: `01 03`, or `every file`. */
const which = (numbers: readonly number[]): string =>
  numbers.length ? `files ${numbers.map(fileNumber).join(" ")}` : "every file";

/**
 * A file's tags with typed ones joined in. A plain word goes under what.
 *
 * @param mode add joins them; keep joins them only to a group the file has none in; replace
 *   makes them the file's tags.
 */
export const joinTags = (
  f: RecordFile,
  tags: readonly { group: TagGroup; name: string }[],
  mode: (typeof TAG_MODES)[number],
): RecordFile => {
  const out: Partial<Record<TagGroup, string[]>> = {};
  for (const g of TAG_GROUPS) {
    const own = mode === "replace" ? [] : [...(f.tags?.[g] ?? [])];
    const typed = tags.filter((t) => t.group === g).map((t) => t.name);
    const joined =
      mode === "keep" && own.length
        ? own
        : [...own, ...typed.filter((t) => !own.some((o) => o.toLowerCase() === t.toLowerCase()))];
    if (joined.length) out[g] = joined;
  }
  const { tags: _old, ...rest } = f;
  return Object.keys(out).length ? { ...rest, tags: out } : rest;
};

/** What to change in an item; each part optional, and at least one given. */
export interface SetInput {
  /** The files the per-file parts change; every file when none. */
  readonly numbers?: readonly number[];
  readonly title?: string;
  /** Its one line: an album's moment, a project's desc. */
  readonly summary?: string;
  /** The picture its card and share preview show, by number. */
  readonly cover?: number;
  /** Its files' order: by time, by name, or as a list (the numbers, in their new order). */
  readonly order?: string;
  readonly caption?: string;
  readonly alt?: string;
  /** Tags for the numbered files: `what|x;scene|y`. */
  readonly tags?: string;
  /** How they join the files' own: add (the default), keep or replace. */
  readonly tagsMode?: string;
  /** A new short name, before its files go up. */
  readonly name?: string;
}

/** What a change to an item did, or with `dryRun` would do. */
export interface Changed {
  readonly path: string;
  readonly notes: readonly string[];
  readonly written: boolean;
}

/**
 * Changes an item's record and its own file only; uploads nothing.
 *
 * @throws InputError for a change that can't be made as asked.
 */
export const setItem = (path: string, input: SetInput, job: Job = {}): Changed => {
  const { item, record, numbers } = target(path, input.numbers);
  const dry = job.dryRun === true;
  const notes: string[] = [];
  let next: MediaRecord = record;
  let to = item.path;
  let learn: Parameters<typeof learnTags>[0] = [];

  // The item's own file: its title and summary.
  const itemWords: Record<string, unknown> = {};
  if (input.title !== undefined) itemWords["title"] = input.title;
  if (input.summary !== undefined) {
    const field = summaryField(item.kind, itemFileOf(item));
    if (!field) throw new InputError(`a ${item.kind} has no summary`);
    itemWords[field] = input.summary;
  }
  const file = itemFileOf(item);
  if (Object.keys(itemWords).length && !(file && existsSync(file)))
    throw new InputError(`${item.path} has no file of its own to hold its title or summary`);
  for (const [k, v] of Object.entries(itemWords)) notes.push(`${k}: ${String(v)}`);

  if (input.cover !== undefined) {
    const n = input.cover;
    const f = record.files.find((x) => x.n === n);
    if (!f || f.kind !== "image")
      throw new InputError(`the cover is a picture's number, and ${n} isn't one`);
    // The cover is the page's: the first of its page document's covers.
    if (!(file?.endsWith(PAGE_NAME) && existsSync(file)))
      throw new InputError(`${item.path} has no page document to hold its cover`);
    // It takes the first cover's place; the others (a slideshow's) stay as they are.
    const was = (readFacts(file)["top"] as { covers?: unknown[] } | undefined)?.covers ?? [];
    itemWords["top.covers"] = [n, ...was.slice(1).filter((c) => c !== n)];
    notes.push(`cover ${fileNumber(n)}`);
  }

  if (input.order !== undefined) {
    const o = ORDERS.find((x) => x === input.order);
    if (!o) throw new InputError(`the order is time, name or list, not "${input.order}"`);
    if (o === "list" && !numbers.length)
      throw new InputError("an order by list takes the numbers in their new order");
    const { list: _list, ...rest } = next;
    next = o === "list" ? { ...rest, order: o, list: numbers } : { ...rest, order: o };
    notes.push(o === "list" ? `order ${numbers.map(fileNumber).join(" ")}` : `order by ${o}`);
  }

  for (const key of ["caption", "alt"] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (!numbers.length) throw new InputError(`a ${key} needs the numbers of its files`);
    next = { ...next, files: eachFile(next, numbers, (f) => ({ ...f, [key]: value })) };
    notes.push(`${which(numbers)}: ${key}`);
  }

  const mode = TAG_MODES.find((m) => m === (input.tagsMode ?? "add"));
  if (!mode) throw new InputError("tags join as add, keep or replace");
  if (input.tags !== undefined) {
    let parsed;
    try {
      parsed = parseTags([input.tags]);
    } catch (error) {
      throw new InputError((error as Error).message);
    }
    const tags = parsed.map((t) => ({
      group: t.group === "keywords" ? ("what" as const) : t.group,
      name: t.name,
    }));
    next = { ...next, files: eachFile(next, numbers, (f) => joinTags(f, tags, mode)) };
    // A page never names a person with no model release.
    const unsigned = next.files.filter(
      (f) => (!numbers.length || numbers.includes(f.n)) && unreleased(f).length,
    );
    if (unsigned.length)
      throw new InputError(
        `${unsigned.map((f) => `file ${fileNumber(f.n)} names ${andList(unreleased(f).map(tagLeaf))}`).join("; ")} with no model release: set the release in the files and sync them`,
      );
    notes.push(
      `${which(numbers)}: tags ${mode} ${tags.map((t) => `${t.group}|${t.name}`).join("; ")}`,
    );
    // Named now, learned once nothing can still refuse the change.
    const fresh = learnTags(tags, true);
    if (fresh.length) notes.push(`new tags for the site: ${fresh.join(", ")}`);
    learn = tags;
  }

  const { name } = input;
  if (name !== undefined) {
    if (!SLUG.test(name)) throw new InputError(`"${name}" is not a short name such as burning-man`);
    if (record.files.length)
      throw new InputError(
        `${item.path} has files on the media host under its address: rename an item before its files go up`,
      );
    to = itemPath(item.kind, name);
    if (readRecord(to)) throw new InputError(`${to} has a record already`);
    if (file && existsSync(file) && existsSync(renamedFolder(item, name)))
      throw new InputError(`${renamedFolder(item, name)} is there already`);
    next = { ...next, names: [...(next.names ?? []), item.path] };
    notes.push(`renamed from ${item.path}`);
  }

  if (!notes.length) throw new InputError("say what to change");
  if (dry) return { path: to, notes, written: false };
  // Every check is done: refused here, nothing has been written.
  refuseInDev(`writing ${to}'s record`);
  if (learn.length) learnTags(learn, false);
  if (Object.keys(itemWords).length) editFacts(file as string, itemWords);
  const changed = withRun(next, byOf(job, "set"), notes);
  if (to === item.path) writeRecord(to, changed);
  else {
    if (file && existsSync(file)) renameItemFile(item, name as string);
    moveRecord(item.path, to, changed);
    // The pictures ticked for it go with it, so none is taken off for the new address.
    moveTicked(item.path, to);
    moveRunLog(item.path, to);
    forgetRecord(item.path);
  }
  return { path: to, notes, written: true };
};

/**
 * Puts an item, or some of its files, on the site (`draft` false), or keeps it off every page,
 * search, the sitemap and feeds (`draft` true).
 */
export const switchItem = (
  path: string,
  draft: boolean,
  numbers: readonly number[] = [],
  job: Job = {},
): Changed => {
  const { item, record } = target(path, numbers);
  const state = draft ? "draft" : "live";
  const flip = <T extends { draft?: true | undefined }>(x: T): T => {
    const { draft: _d, ...rest } = x;
    return (draft ? { ...rest, draft: true } : rest) as T;
  };
  const next: MediaRecord = numbers.length
    ? { ...record, files: eachFile(record, numbers, flip) }
    : flip(record);
  const note = `${numbers.length ? which(numbers) : "the item"} ${state}`;
  if (!draft) {
    // Going live is checked as a sync checks it: no named person with no release, and every
    // picture a page shows has its alt text (the record's own check says which).
    const wasLive = new Set(
      record.draft ? [] : record.files.filter((f) => !f.draft).map((f) => f.n),
    );
    const going = next.draft ? [] : next.files.filter((f) => !f.draft && !wasLive.has(f.n));
    const unsigned = going.filter((f) => unreleased(f).length);
    if (unsigned.length)
      throw new InputError(
        `${unsigned.map((f) => `file ${fileNumber(f.n)} names ${andList(unreleased(f).map(tagLeaf))}`).join("; ")} with no model release: set the release, or keep it a draft`,
      );
    const checked = recordSchema.safeParse(next);
    if (!checked.success)
      throw new InputError(
        `${item.path} can't go live: ${checked.error.issues
          .map((i) => {
            const at = i.path[0] === "files" ? next.files[i.path[1] as number] : undefined;
            return at ? `${at.name}: ${i.message}` : i.message;
          })
          .join("; ")}`,
      );
  }
  if (job.dryRun === true) return { path: item.path, notes: [note], written: false };
  writeRecord(item.path, withRun(next, byOf(job, state), [note]));
  return { path: item.path, notes: [note], written: true };
};
