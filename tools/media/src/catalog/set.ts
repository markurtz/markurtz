// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media catalog set <item> [numbers…]` changes records and items' files only, and uploads
 * nothing: an item's title and summary, its cover, its files' order, captions, alt text and tags,
 * its short name, and its select rule. `media catalog live` and `draft` switch a whole item, or
 * single files, on and off the site.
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
  type MediaRecord,
  type RecordFile,
  type TagGroup,
} from "@markurtz/media-contract/records";
import { tagLeaf, unreleased } from "@markurtz/media-contract/tags";
import { parseTags } from "../meta/tags.ts";
import { parseRule, ruleText } from "../sync/select.ts";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { andList, EXIT } from "../shared/output.ts";
import { text } from "../shared/run.ts";
import { editFacts, itemFileOf, renameItemFile, SUMMARY_FIELD } from "./items.ts";
import { learnTags } from "./labels.ts";
import { itemOf, moveRecord, readRecord, withRun, writeRecord, type Item } from "./records.ts";

/** How new tags join a file's own. */
export const TAG_MODES = ["add", "keep", "replace"] as const;

/** The item a command names, its record, and the file numbers after it. */
export const target = (
  words: readonly string[],
  hint: string,
): { item: Item; record: MediaRecord; numbers: number[] } => {
  const [word, ...rest] = words;
  const item = itemOf(word, hint);
  const record = readRecord(item.path);
  if (!record)
    throw new Error(`${item.path} has no record: make one with media catalog new ${item.kind}`);
  const numbers = rest.map((w) => {
    const n = /^\d+$/.test(w) ? Number(w) : Number.NaN;
    if (!record.files.some((f) => f.n === n))
      throw new UsageError(
        `${item.path} has no file ${w}: its files are ${record.files.map((f) => fileNumber(f.n)).join(" ") || "none yet"}`,
        hint,
      );
    return n;
  });
  return { item, record, numbers };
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

const setRun = async (ctx: Context): Promise<number> => {
  const { output, flags, words } = ctx;
  const hint = "media catalog set --help";
  const { item, record, numbers } = target(words, hint);
  const dry = flags["dry-run"] === true;
  const notes: string[] = [];
  let next: MediaRecord = record;
  let path = item.path;

  // The item's own file: its title and summary.
  const itemWords: Record<string, unknown> = {};
  const title = text(flags, "title");
  const summary = text(flags, "summary");
  if (title !== undefined) itemWords["title"] = title;
  if (summary !== undefined) {
    const field = SUMMARY_FIELD[item.kind];
    if (!field) throw new UsageError(`a ${item.kind} has no summary`, hint);
    itemWords[field] = summary;
  }
  const file = itemFileOf(item);
  if (Object.keys(itemWords).length && !(file && existsSync(file)))
    throw new Error(`${item.path} has no file of its own to hold its title or summary`);
  for (const [k, v] of Object.entries(itemWords)) notes.push(`${k}: ${String(v)}`);

  const cover = text(flags, "cover");
  if (cover !== undefined) {
    const n = Number(cover);
    const f = record.files.find((x) => x.n === n);
    if (!f || f.kind !== "image")
      throw new UsageError(`the cover is a picture's number, and ${cover} isn't one`, hint);
    next = { ...next, cover: n };
    notes.push(`cover ${fileNumber(n)}`);
  }

  const order = text(flags, "order");
  if (order !== undefined) {
    const o = ORDERS.find((x) => x === order);
    if (!o) throw new UsageError(`--order is time, name or list, not "${order}"`, hint);
    if (o === "list" && !numbers.length)
      throw new UsageError("--order list takes the numbers in their new order", hint);
    const { list: _list, ...rest } = next;
    next = o === "list" ? { ...rest, order: o, list: numbers } : { ...rest, order: o };
    notes.push(o === "list" ? `order ${numbers.map(fileNumber).join(" ")}` : `order by ${o}`);
  }

  for (const key of ["caption", "alt"] as const) {
    const value = text(flags, key);
    if (value === undefined) continue;
    if (!numbers.length) throw new UsageError(`--${key} needs the numbers of its files`, hint);
    next = { ...next, files: eachFile(next, numbers, (f) => ({ ...f, [key]: value })) };
    notes.push(`${which(numbers)}: ${key}`);
  }

  const tagWords = text(flags, "tags");
  const mode = TAG_MODES.find((m) => m === (text(flags, "tags-mode") ?? "add"));
  if (!mode) throw new UsageError("--tags-mode is add, keep or replace", hint);
  if (tagWords !== undefined) {
    const tags = parseTags([tagWords]).map((t) => ({
      group: t.group === "keywords" ? ("what" as const) : t.group,
      name: t.name,
    }));
    next = { ...next, files: eachFile(next, numbers, (f) => joinTags(f, tags, mode)) };
    // A page never names a person with no model release.
    const unsigned = next.files.filter(
      (f) => (!numbers.length || numbers.includes(f.n)) && unreleased(f).length,
    );
    if (unsigned.length)
      throw new UsageError(
        `${unsigned.map((f) => `file ${fileNumber(f.n)} names ${andList(unreleased(f).map(tagLeaf))}`).join("; ")} with no model release: set the release in the files (media meta fix <folder> --release unlimited) and sync them`,
        hint,
      );
    notes.push(
      `${which(numbers)}: tags ${mode} ${tags.map((t) => `${t.group}|${t.name}`).join("; ")}`,
    );
    const fresh = learnTags(tags, dry);
    if (fresh.length) notes.push(`new tags for the site: ${fresh.join(", ")}`);
  }

  const select = text(flags, "select");
  if (select !== undefined) {
    if (select === "default") {
      const { select: _s, ...rest } = next;
      next = rest;
      notes.push("select: the default rule");
    } else {
      const rule = ruleText(parseRule(select));
      next = { ...next, select: rule };
      notes.push(`select: ${rule}`);
    }
  }

  const name = text(flags, "name");
  if (name !== undefined) {
    if (!SLUG.test(name))
      throw new UsageError(`"${name}" is not a short name such as burning-man`, hint);
    if (record.files.length)
      throw new Error(
        `${item.path} has files on the media host under its address: rename an item before its files go up`,
      );
    path = itemPath(item.kind, name);
    if (readRecord(path)) throw new Error(`${path} has a record already`);
    next = { ...next, names: [...(next.names ?? []), item.path] };
    notes.push(`renamed from ${item.path}`);
  }

  if (!notes.length) throw new UsageError("say what to change", hint);
  for (const n of notes) output.line(`${path}: ${n}`);
  if (dry) {
    output.summary("Dry run: nothing was written.");
    output.result({ path, notes, written: false });
    return EXIT.ok;
  }
  if (Object.keys(itemWords).length) editFacts(file as string, itemWords);
  const changed = withRun(next, ctx.line ?? "media catalog set", notes);
  if (path === item.path) writeRecord(path, changed);
  else {
    if (file && existsSync(file)) renameItemFile(item, name as string);
    moveRecord(item.path, path, changed);
  }
  output.summary(`Changed ${path}. Commit it, and the site shows it on its next deploy.`);
  output.result({ path, notes, written: true });
  return EXIT.ok;
};

export const setCommand: Command = {
  name: "set",
  summary: "Change an item's record and words (uploads nothing)",
  usage: "<item> [numbers…]",
  flags: {
    title: { value: "words", help: "Its title" },
    summary: { value: "words", help: "Its one line: an album's moment, a project's desc" },
    cover: { value: "number", help: "The picture its card and share preview show" },
    order: { value: "how", help: "Order its files by time, name, or list (the numbers given)" },
    caption: { value: "words", help: "The caption of the numbered files" },
    alt: { value: "words", help: "The alt text of the numbered files" },
    tags: {
      value: "tags",
      help: "Tags for the numbered files (all without numbers): what|x;scene|y",
    },
    "tags-mode": { value: "mode", help: "add (the default), keep or replace" },
    name: { value: "short name", help: "A new short name; the old address redirects" },
    select: {
      value: "rule",
      help: 'Which files sync sends, such as "4+ stars, not private"; default to clear',
    },
  },
  more: [
    "Examples:",
    "  media catalog set studio/albums/antarctica --cover 7",
    "  media catalog set studio/albums/antarctica 3 4 --tags 'what|animals|penguin'",
  ],
  run: setRun,
};

/** Switches an item, or some of its files, live or draft. */
const switcher =
  (draft: boolean) =>
  async (ctx: Context): Promise<number> => {
    const { output, flags, words } = ctx;
    const hint = `media catalog ${draft ? "draft" : "live"} --help`;
    const { item, record, numbers } = target(words, hint);
    const state = draft ? "draft" : "live";
    const flip = <T extends { draft?: true | undefined }>(x: T): T => {
      const { draft: _d, ...rest } = x;
      return (draft ? { ...rest, draft: true } : rest) as T;
    };
    const next: MediaRecord = numbers.length
      ? { ...record, files: eachFile(record, numbers, flip) }
      : flip(record);
    const note = `${numbers.length ? which(numbers) : "the item"} ${state}`;
    output.line(`${item.path}: ${note}`);
    if (flags["dry-run"] === true) {
      output.summary("Dry run: nothing was written.");
      output.result({ path: item.path, state, numbers, written: false });
      return EXIT.ok;
    }
    writeRecord(item.path, withRun(next, ctx.line ?? `media catalog ${state}`, [note]));
    output.summary(`${item.path}: ${note}. Commit it, and the site shows it on its next deploy.`);
    output.result({ path: item.path, state, numbers, written: true });
    return EXIT.ok;
  };

export const liveCommand: Command = {
  name: "live",
  summary: "Put an item, or some of its files, on the site",
  usage: "<item> [numbers…]",
  flags: {},
  run: switcher(false),
};

export const draftCommand: Command = {
  name: "draft",
  summary: "Keep an item, or some of its files, off every page, search, the sitemap and feeds",
  usage: "<item> [numbers…]",
  flags: {},
  run: switcher(true),
};
