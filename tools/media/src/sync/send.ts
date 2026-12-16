// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media sync <files or folders…> [--to <item>]`: sends a folder's pictures to its item. It
 * matches the pictures with the item's record by their pixels' fingerprints (so the Mac keeps no
 * state), applies the select rule, shows what changes, asks, then makes each picture's web copies
 * with only the published facts in them, uploads them four at a time and writes the record after
 * each, so a rerun picks up where one stopped.
 *
 * Each folder is its own item: the one whose record shares its pictures, the album named after
 * the folder, or a new album made the way `media catalog new` makes one. `--to` sends everything
 * given to one item.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { basename, dirname } from "node:path";
import { imageFile } from "@markurtz/media-contract/files";
import {
  fileKey,
  fileNumber,
  ITEM_KINDS,
  ITEMS,
  itemPath,
  OUTCOMES,
  parseItemPath,
  SLUG,
  type MediaRecord,
  type Outcome,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { folderTitle, newCommand, slugOf } from "../catalog/new.ts";
import { learnTags } from "../catalog/labels.ts";
import {
  allRecords,
  emptyRecord,
  itemOf,
  readRecord,
  withRun,
  writeRecord,
} from "../catalog/records.ts";
import { TAG_MODES } from "../catalog/set.ts";
import { shown } from "../meta/engine.ts";
import { gather } from "../meta/files.ts";
import { Gazetteer } from "../meta/places.ts";
import { type Command, type Context, UsageError } from "../shared/args.ts";
import { goAhead } from "../shared/ask.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { count, EXIT } from "../shared/output.ts";
import { pool } from "../shared/pool.ts";
import { paths, text, withExifTool } from "../shared/run.ts";
import { storageFromEnv, type Storage } from "../storage.ts";
import { makeCopies, versionFor } from "./make/image.ts";
import { changes, diffItem, matchItem, uploads, type Diff, type Step } from "./match.ts";
import { readFolder } from "./read.ts";
import { entryFor, fileTags, gapsOf, madeOf, type Picture } from "./record.ts";
import { passes, ruleFor, ruleText, SELECT_FLAGS } from "./select.ts";

const HINT = "media sync --help";

/** How many uploads run at once. */
export const UPLOADS = 4;

/** The item `--to` names: a page path, or a kind and then a page path or short name. */
export const targetOf = (
  to: string | undefined,
  words: readonly string[],
): { path?: string; words: string[] } => {
  if (to === undefined) return { words: [...words] };
  const kind = ITEM_KINDS.find((k) => k === to);
  if (!kind) return { path: itemOf(to, HINT).path, words: [...words] };
  const at = words.findIndex(
    (w) => parseItemPath(w)?.kind === kind || (!existsSync(w) && SLUG.test(w)),
  );
  if (at === -1)
    throw new UsageError(
      `--to ${kind} needs the item after it, such as ${ITEMS[kind].folder}/<name>`,
      HINT,
    );
  const word = words[at] as string;
  return {
    path: itemPath(kind, parseItemPath(word)?.slug ?? word),
    words: words.filter((_, i) => i !== at),
  };
};

/** The files of a run, one list per item: everything for `--to`, else each folder's own. */
export const groupsOf = (files: readonly string[], to: string | undefined): string[][] => {
  if (to !== undefined) return [[...files]];
  const byFolder = new Map<string, string[]>();
  for (const f of files) byFolder.set(dirname(f), [...(byFolder.get(dirname(f)) ?? []), f]);
  return [...byFolder.values()];
};

/** Where an outcome's lines start, lined up. */
const WIDTH = Math.max(...OUTCOMES.map((o) => o.length));

/** One step as a line of the diff. */
export const stepLine = (s: Step<Picture>): string =>
  `  ${s.outcome.padEnd(WIDTH)}  ${fileNumber(s.n)}  ${(s.candidate ?? (s.before as RecordFile)).name}${
    s.outcome === "renamed" ? ` (was ${(s.before as RecordFile).name})` : ""
  }`;

/** How many steps had each outcome, leaving out outcomes none had. */
export const countsOf = (steps: readonly Step[]): Partial<Record<Outcome, number>> => {
  const out: Partial<Record<Outcome, number>> = {};
  for (const s of steps) out[s.outcome] = (out[s.outcome] ?? 0) + 1;
  return out;
};

/** The counts as words: "2 new, 1 re-edited, 40 same". */
export const countsText = (counts: Partial<Record<Outcome, number>>): string =>
  OUTCOMES.filter((o) => counts[o])
    .map((o) => `${counts[o]} ${o}`)
    .join(", ") || "no pictures";

/** The commands that fill a folder's gaps. */
export const gapFixes = (folder: string, gaps: readonly string[]): string[] => [
  ...(gaps.some((g) => g !== "alt text")
    ? [`media meta fix ${folder} --track <your.gpx>   (or --place <town>, --zone <±hh:mm>)`]
    : []),
  ...(gaps.includes("alt text")
    ? [`media meta sheet ${folder} -o edits.csv   then fill it in and: media meta apply edits.csv`]
    : []),
];

/** What one item's run did, for --json. */
interface ItemResult {
  readonly path: string;
  readonly rule: string;
  readonly counts: Partial<Record<Outcome, number>>;
  readonly leftOut: number;
  readonly notPassing: number[];
  readonly gaps: Record<string, string[]>;
  readonly newTags: string[];
  readonly kept: string[];
  readonly sent: boolean;
  /** Whether it stopped on gaps. */
  readonly stopped: boolean;
}

/** Puts a file into a record by its number, keeping the files in number order. */
export const withFile = (r: MediaRecord, f: RecordFile): MediaRecord => ({
  ...r,
  files: [...r.files.filter((x) => x.n !== f.n), f].toSorted((a, b) => a.n - b.n),
  next: Math.max(r.next, f.n + 1),
});

/** The record a folder with no match goes to: its album by name, made first if it is new. */
const albumFor = async (
  ctx: Context,
  folder: string,
): Promise<{ path: string; record: MediaRecord } | undefined> => {
  const path = itemPath("album", slugOf(folderTitle(basename(folder))));
  const known = readRecord(path);
  if (known) return { path, record: known };
  ctx.output.line(`${shown(folder)}: no item has these pictures, so it becomes a new album.`);
  const flags = Object.fromEntries(
    ["yes", "dry-run"].filter((f) => ctx.flags[f] === true).map((f) => [f, true]),
  );
  await newCommand.run({
    ...ctx,
    output: ctx.output.nested(),
    words: ["album"],
    flags: { ...flags, from: folder },
  });
  const made = readRecord(path);
  if (made) return { path, record: made };
  return ctx.flags["dry-run"] === true ? { path, record: emptyRecord("album", false) } : undefined;
};

/** Sends one item's pictures. */
const sendItem = async (
  ctx: Context,
  tool: ExifTool,
  storage: Storage,
  places: Gazetteer,
  files: readonly string[],
  to: string | undefined,
): Promise<ItemResult | undefined> => {
  const { output, flags } = ctx;
  const dry = flags["dry-run"] === true;
  const mode = (text(flags, "tags-mode") ?? "add") as (typeof TAG_MODES)[number];
  const folder = dirname(files[0] as string);

  // Which item: the one named, else the one sharing these pictures, else the folder's album.
  const read = await readFolder(tool, files, places);
  let path = to ?? matchItem(allRecords(), read.pictures);
  let record = path === undefined ? undefined : readRecord(path);
  if (to !== undefined && !record)
    throw new Error(
      `${to} has no record: make it with media catalog new ${(parseItemPath(to) as { kind: string }).kind} ${to} --from ${shown(folder)}`,
    );
  if (path === undefined) {
    const album = await albumFor(ctx, folder);
    if (!album) {
      output.summary(`${shown(folder)}: nothing sent.`);
      return undefined;
    }
    ({ path, record } = album);
  }
  const item = record as MediaRecord;
  if (!ITEMS[item.kind].takes.includes("image"))
    throw new Error(`a ${item.kind} takes no pictures: ${path} gets its PDF another way`);

  const { rule, from } = ruleFor(flags, item.select);
  const kept = read.kept;
  const pictures = read.pictures.map((p) => Object.assign(p, { passes: passes(rule, p.facts) }));
  const hosted = new Set(await storage.list(`${path}/`));
  const diff: Diff<Picture> = diffItem(path, item, pictures, {
    version: (c) => versionFor(c.fingerprint),
    entry: (c, before) => entryFor(c, before.n, madeOf(before), before, mode),
    hosted: (k) => hosted.has(k),
  });
  const todo = diff.steps.filter((s) => changes(s.outcome));
  const gaps: Record<string, string[]> = {};
  for (const s of todo) {
    const g = gapsOf(s.candidate as Picture, s.before);
    if (g.length) gaps[(s.candidate as Picture).name] = g;
  }
  const newTags = learnTags(
    todo.flatMap((s) => fileTags((s.candidate as Picture).facts)),
    true,
  );
  const result = (sent: boolean, stopped = false): ItemResult => ({
    path: path as string,
    rule: `${ruleText(rule)} (${from})`,
    counts: countsOf(diff.steps),
    leftOut: diff.leftOut,
    notPassing: diff.notPassing.map((f) => f.n),
    gaps,
    newTags,
    kept,
    sent,
    stopped,
  });

  output.line(`${path} ← ${shown(folder)}`);
  output.line(
    `  rule: ${ruleText(rule)}, from ${from}; it left out ${count(diff.leftOut, "picture")}`,
  );
  for (const s of diff.steps) if (s.outcome !== "same") output.line(stepLine(s));
  for (const k of kept) output.line(`  kept    ${k}`);
  if (newTags.length) output.line(`  new tags: ${newTags.join(", ")}`);
  for (const f of diff.notPassing)
    output.error(
      `${path}: ${fileNumber(f.n)} ${f.name} is on the site but no longer passes the rule; to take it off: media sync remove ${path} ${fileNumber(f.n)}`,
    );
  const gapNames = Object.keys(gaps);
  if (gapNames.length) {
    const all = [...new Set(Object.values(gaps).flat())];
    for (const name of gapNames) output.error(`${name}: no ${andText(gaps[name] as string[])}`);
    if (flags["allow-gaps"] !== true) {
      output.error(
        [
          `${path}: ${count(gapNames.length, "picture")} lack facts the site needs. Fill them with:`,
          ...gapFixes(shown(folder), all).map((c) => `  ${c}`),
          "or add --allow-gaps to send them anyway (a picture with no alt text stays a draft).",
        ].join("\n"),
      );
      output.summary(
        `${path}: ${countsText(countsOf(diff.steps))}. Nothing sent: fill the gaps first.`,
      );
      return result(false, true);
    }
  }
  const up = todo.filter((s) => uploads(s.outcome));
  if (!todo.length) {
    output.summary(`${path}: ${countsText(countsOf(diff.steps))}. Nothing to send.`);
    return result(false);
  }
  const question = up.length
    ? `Send ${count(up.length, "picture")} to ${path}${todo.length > up.length ? ` and update ${todo.length - up.length} in its record` : ""}?`
    : `Update ${count(todo.length, "picture")} in ${path}'s record?`;
  if (!(await goAhead(ctx, question))) {
    output.summary(
      `${path}: ${countsText(countsOf(diff.steps))}. ${dry ? "Dry run: nothing was sent." : "Nothing sent."}`,
    );
    return result(false);
  }

  // The record is written after each file, so a run that stops can be run again.
  learnTags(
    todo.flatMap((s) => fileTags((s.candidate as Picture).facts)),
    false,
  );
  let current: MediaRecord = item;
  const save = (f: RecordFile): void => {
    current = withFile(current, f);
    writeRecord(path as string, current);
  };
  for (const s of todo)
    if (!uploads(s.outcome)) {
      const before = s.before as RecordFile;
      save(entryFor(s.candidate as Picture, s.n, madeOf(before), before, mode));
    }
  const bar = output.progress(up.length, "sent");
  await pool(up, UPLOADS, async (s) => {
    const p = s.candidate as Picture;
    const version = versionFor(p.fingerprint);
    // The words the record keeps where the file has none go into the copies too.
    const word = (k: "title" | "caption" | "alt"): string | undefined =>
      p.facts[k] ?? s.before?.[k];
    const facts = { ...p.facts };
    for (const k of ["title", "caption", "alt"] as const) {
      const w = word(k);
      if (w !== undefined) facts[k] = w;
    }
    const copies = await makeCopies(tool, p.file, facts);
    const key = fileKey(path as string, s.n);
    for (const c of copies.files)
      // oxlint-disable-next-line no-await-in-loop -- one picture's copies go up in turn
      await storage.put(imageFile(key, version, c.width), { path: c.file }, "image/webp");
    save(
      entryFor(
        p,
        s.n,
        {
          version,
          width: copies.width,
          height: copies.height,
          widths: copies.files.map((c) => c.width),
          preview: copies.preview,
        },
        s.before,
        mode,
      ),
    );
    bar.tick(p.name);
  });
  bar.done();
  const counts = countsOf(diff.steps);
  const ran = withRun(current, ctx.line ?? "media sync", [
    ...(newTags.length ? [`new tags: ${newTags.join(", ")}`] : []),
    ...(gapNames.length ? [`sent with gaps: ${gapNames.join(", ")}`] : []),
  ]);
  const [run, ...older] = ran.runs;
  writeRecord(path, {
    ...ran,
    runs: [
      {
        ...(run as (typeof ran.runs)[0]),
        counts,
        files: Object.fromEntries(diff.steps.map((s) => [fileNumber(s.n), s.outcome])),
      },
      ...older,
    ],
  });
  output.summary(
    `${path}: ${countsText(counts)}. Sent ${count(up.length, "picture")}. Commit its record, and the site shows them on its next deploy.`,
  );
  return result(true);
};

/** A list as words: "time, place and alt text". */
const andText = (items: readonly string[]): string =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const run = async (ctx: Context): Promise<number> => {
  const { output, flags } = ctx;
  if (flags["dev"] === true)
    throw new UsageError(
      "public pictures have one bucket, so sync has no --dev: leave MEDIA_DRIVER unset to try a run, which writes to apps/web/public/media",
      HINT,
    );
  const mode = text(flags, "tags-mode") ?? "add";
  if (!(TAG_MODES as readonly string[]).includes(mode))
    throw new UsageError(`--tags-mode is add, keep or replace, not "${mode}"`, HINT);
  const target = targetOf(text(flags, "to"), ctx.words);
  if (target.path !== undefined && parseItemPath(target.path)?.kind === "gallery")
    throw new UsageError(
      "client galleries don't go through sync yet: use mise run //tools/media:gallery --make <folder>",
      HINT,
    );
  const files = gather(paths(target.words, HINT));
  const storage = storageFromEnv();
  const results = await withExifTool(async (tool) => {
    const places = new Gazetteer(tool);
    const out: ItemResult[] = [];
    for (const group of groupsOf(files, target.path)) {
      // oxlint-disable-next-line no-await-in-loop -- one item at a time, each asked about in turn
      const r = await sendItem(ctx, tool, storage, places, group, target.path);
      if (r) out.push(r);
    }
    return out;
  });
  output.result({ storage: storage.name, items: results });
  return results.some((r) => r.stopped) ? EXIT.failed : EXIT.ok;
};

export const sendCommand: Command = {
  name: "send",
  summary: "Send a folder's pictures to its item: match, select, show, ask, upload, record",
  usage: "<files or folders…> [--to <item>]",
  flags: {
    to: {
      value: "item",
      help: "The item everything goes to, by its page path (or its kind, then its path)",
    },
    ...SELECT_FLAGS,
    "tags-mode": {
      value: "mode",
      help: "How the files' tags join the record's: add (default), keep or replace",
    },
    "allow-gaps": { help: "Send pictures that lack a time, place or alt text, and list them" },
  },
  more: [
    "Each folder is its own item: the one whose record shares its pictures, the album named",
    "after the folder, or a new album. Nothing is removed: see media sync remove.",
    "",
    "Examples:",
    "  media sync ~/Pictures/Exports/Antarctica --to studio/albums/antarctica --dry-run",
    "  media sync ~/Pictures/Exports --rating 4+",
  ],
  run,
};
