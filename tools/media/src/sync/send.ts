// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * `media sync <files or folders…> [--to <item>]`: sends a folder's files to its item. It matches
 * the files with the item's record by their fingerprints (so the Mac keeps no state), applies the
 * select rule to the pictures, shows what changes, asks, then makes each file's web copies (a
 * picture's WebP sizes with only the published facts in them, a film's 1080p and 4K copies and
 * poster, a PDF's cover) and uploads them with the PDFs and other downloads as they are, four at a
 * time, writing the record after each, so a rerun picks up where one stopped.
 *
 * Each folder is its own item: the one whose record shares its pictures, the album named after
 * the folder, or a new album made the way `media catalog new` makes one. `--to` sends everything
 * given to one item.
 *
 * @module
 */

import { existsSync, statSync } from "node:fs";
import { basename, dirname } from "node:path";
import { downloadFile, filmFile, imageFile, posterFile } from "@markurtz/media-contract/files";
import {
  fileKey,
  fileNumber,
  ITEM_KINDS,
  ITEMS,
  itemPath,
  OUTCOMES,
  parseItemPath,
  SLUG,
  type FileKind,
  type MediaRecord,
  type Outcome,
  type RecordFile,
  tagLeaf,
} from "@markurtz/media-contract/records";
import { folderTitle, newCommand, slugOf } from "../catalog/new.ts";
import { learnGear, newGearText, recordName, type Shot } from "../catalog/gear.ts";
import { albumFactsFor, factNotes, showFacts, writeFacts } from "../catalog/album-gear.ts";
import { gearKey } from "@markurtz/media-contract/gear";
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
import { andList, count, EXIT } from "../shared/output.ts";
import { pool } from "../shared/pool.ts";
import { paths, text, withExifTool, withScratch } from "../shared/run.ts";
import { clientFromEnv } from "../shared/client.ts";
import { storageFromEnv, type Storage } from "../storage.ts";
import { sendGallery } from "./gallery.ts";
import { MADE_FILE } from "./make/file.ts";
import { MADE, makeCopies, versionFor, type Copies } from "./make/image.ts";
import { makeCover, MADE_PDF } from "./make/pdf.ts";
import { MADE_VIDEO, makeFilm, type Probe } from "./make/video.ts";
import { changes, diffItem, matchItem, uploads, type Diff, type Step } from "./match.ts";
import { readFolder } from "./read.ts";
import {
  cameraOf,
  entryFor,
  fileTags,
  gapsOf,
  LICENSE_URLS,
  licenseOf,
  rightsOf,
  unreleasedIn,
  isShot,
  madeOf,
  type Made,
  type Upload,
} from "./record.ts";
import { passes, ruleFor, ruleText, SELECT_FLAGS } from "./select.ts";

const HINT = "media sync --help";

/** How many uploads run at once. */
export const UPLOADS = 4;

/** How each kind of file's web copies are made, which its version comes from. */
export const MADE_BY: Readonly<Record<FileKind, string>> = {
  image: MADE,
  video: MADE_VIDEO,
  pdf: MADE_PDF,
  file: MADE_FILE,
};

/** Each kind of file in words, for the run's lines. */
const KIND_WORDS: Readonly<Record<FileKind, string>> = {
  image: "pictures",
  video: "films",
  pdf: "PDFs",
  file: "3D, CAD or data files",
};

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
export const stepLine = (s: Step<Upload>): string =>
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
    .join(", ") || "no files";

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
  /** Cameras and lenses Toolkit didn't list: added to it, or to add by hand. */
  readonly newGear: string[];
  /** The album's camera and lenses facts this run writes (or, on a dry run, would). */
  readonly albumFacts: Readonly<Record<string, string | null>>;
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
  ctx.output.line(`${shown(folder)}: no item has these files, so it becomes a new album.`);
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

/** A picture's or PDF cover's copies as the record keeps them. */
const madeFromCopies = (version: string, c: Copies): Made => ({
  version,
  width: c.width,
  height: c.height,
  widths: c.files.map((f) => f.width),
  preview: c.preview,
});

/** Puts a picture's or PDF cover's WebP copies on the host. */
const putWidths = async (storage: Storage, key: string, version: string, c: Copies) => {
  for (const f of c.files)
    // oxlint-disable-next-line no-await-in-loop -- one file's copies go up in turn
    await storage.put(imageFile(key, version, f.width), { path: f.file }, "image/webp");
};

/**
 * Makes one file's web copies and puts them on the host.
 *
 * @returns Its web copies as the record keeps them.
 */
export const sendFile = async (
  tool: ExifTool,
  storage: Storage,
  key: string,
  u: Upload,
  before: RecordFile | undefined,
): Promise<Made> => {
  const version = versionFor(u.fingerprint, MADE_BY[u.kind]);
  if (u.kind === "file") {
    await storage.put(downloadFile(key, version, u.name), { path: u.file }, u.type as string);
    return { version, bytes: u.bytes, type: u.type as string };
  }
  return withScratch("media-sync", (dir) => sendMade(tool, storage, key, u, before, version, dir));
};

/** Makes a film's, picture's or PDF's copies in a scratch folder and puts them on the host. */
const sendMade = async (
  tool: ExifTool,
  storage: Storage,
  key: string,
  u: Upload,
  before: RecordFile | undefined,
  version: string,
  dir: string,
): Promise<Made> => {
  if (u.kind === "video") {
    const film = await makeFilm(u.file, u.probe as Probe, dir);
    for (const c of film.copies)
      // oxlint-disable-next-line no-await-in-loop -- one film's copies go up in turn
      await storage.put(filmFile(key, version, c.copy), { path: c.file }, "video/mp4");
    await storage.put(posterFile(key, version), { path: film.poster }, "image/jpeg");
    return {
      version,
      width: film.width,
      height: film.height,
      copies: film.copies.map((c) => c.copy),
      duration: film.duration,
      preview: film.preview,
    };
  }
  if (u.kind === "image") {
    // The words the record keeps where the file has none go into the copies too.
    const facts = { ...u.facts, ...rightsOf(u.facts, before) };
    for (const k of ["title", "headline", "caption", "alt"] as const) {
      const w = u.facts[k] ?? before?.[k];
      if (w !== undefined) facts[k] = w;
    }
    const license = licenseOf(u.kind, before);
    const copies = await makeCopies(tool, u.file, facts, dir, license && LICENSE_URLS[license]);
    await putWidths(storage, key, version, copies);
    return madeFromCopies(version, copies);
  }
  await storage.put(downloadFile(key, version, u.name), { path: u.file }, "application/pdf");
  const cover = await makeCover(u.file, dir);
  await putWidths(storage, key, version, cover);
  return { ...madeFromCopies(version, cover), pages: u.pages, bytes: u.bytes };
};

/** Sends one item's files. */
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

  // Which item: the one named, else the one sharing these files, else the folder's album.
  const read = await readFolder({ tool, places }, files);
  let path = to ?? matchItem(allRecords(), read.uploads);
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
  const takes = ITEMS[item.kind].takes;

  const { rule, from } = ruleFor(flags, item.select);
  const kept = [
    ...read.kept,
    ...read.uploads
      .filter((u) => !takes.includes(u.kind))
      .map(
        (u) =>
          `${shown(u.file)}: ${/^[aeiou]/.test(item.kind) ? "an" : "a"} ${item.kind} takes no ${KIND_WORDS[u.kind]}, so it stays`,
      ),
  ].toSorted();
  // The rule picks pictures, as Lightroom rates them; films, PDFs and downloads all go.
  const candidates = read.uploads
    .filter((u) => takes.includes(u.kind))
    .map((u) => Object.assign(u, { passes: u.kind !== "image" || passes(rule, u.facts) }));
  const hosted = new Set(await storage.list(`${path}/`));
  const diff: Diff<Upload> = diffItem(path, item, candidates, {
    version: (c) => versionFor(c.fingerprint, MADE_BY[c.kind]),
    entry: (c, before) => entryFor(c, before.n, madeOf(before), before, mode, item.kind),
    hosted: (k) => hosted.has(k),
  });
  const todo = diff.steps.filter((s) => changes(s.outcome));
  const gaps: Record<string, string[]> = {};
  for (const s of todo) {
    const g = gapsOf(s.candidate as Upload, s.before);
    if (g.length) gaps[(s.candidate as Upload).name] = g;
  }
  // Every file that goes, changed or not, as its record will have it: tags set with catalog set
  // count too.
  const unsigned: Record<string, string[]> = {};
  for (const s of diff.steps) {
    const u = s.candidate as Upload | undefined;
    const who = u ? unreleasedIn(u, s.n, s.before, s.outcome === "same" ? "keep" : mode) : [];
    if (who.length) unsigned[(u as Upload).name] = who;
  }
  const newTags = learnTags(
    todo.flatMap((s) => fileTags((s.candidate as Upload).facts)),
    true,
  );
  // Every file that goes, sent before or not: gear Toolkit lacks is added even when nothing changed.
  // What the record names once this run is done: changed files as they are now, the rest as
  // recorded (so a run after one that stopped partway still adds their gear), and the published
  // files the rule now leaves out, which stay on the site.
  const shots: Shot[] = [
    ...diff.steps.flatMap((s): Shot[] => {
      const u = s.candidate as Upload | undefined;
      if (u && changes(s.outcome))
        return isShot(u.kind) ? [{ camera: cameraOf(u.info), lens: u.info?.lens }] : [];
      return s.before ? [s.before] : [];
    }),
    ...diff.notPassing,
  ];
  // Gear with no home on Toolkit is only listed, so it is listed for the files that change.
  const changed = new Set(
    todo
      .map((s) => s.candidate as Upload)
      .flatMap((u) => (isShot(u.kind) ? [cameraOf(u.info), u.info?.lens] : []))
      .filter((n): n is string => !!n)
      .map(gearKey),
  );
  const newGear = learnGear(shots, true)
    .filter((g) => g.to || changed.has(gearKey(g.name)))
    .map(newGearText);
  // The album's facts, from its record as this run leaves it.
  const facts =
    item.kind === "album"
      ? albumFactsFor(
          path,
          shots.map((x) => ({ camera: recordName(x.camera), lens: recordName(x.lens) })),
        )
      : undefined;
  const result = (sent: boolean, stopped = false): ItemResult => ({
    path: path as string,
    rule: `${ruleText(rule)} (${from})`,
    counts: countsOf(diff.steps),
    leftOut: diff.leftOut,
    notPassing: diff.notPassing.map((f) => f.n),
    gaps,
    newTags,
    newGear,
    albumFacts: facts?.changed ?? {},
    kept,
    sent,
    stopped,
  });

  output.line(`${path} ← ${shown(folder)}`);
  if (candidates.some((u) => u.kind === "image"))
    output.line(
      `  rule for pictures: ${ruleText(rule)}, from ${from}; it left out ${count(diff.leftOut, "picture")}`,
    );
  for (const s of diff.steps) if (s.outcome !== "same") output.line(stepLine(s));
  for (const k of kept) output.line(`  kept    ${k}`);
  if (newTags.length) output.line(`  new tags: ${newTags.join(", ")}`);
  for (const g of newGear) output.line(`  new gear: ${g}`);
  for (const f of diff.notPassing)
    output.error(
      `${path}: ${fileNumber(f.n)} ${f.name} is on the site but no longer passes the rule; to take it off: media sync remove ${path} ${fileNumber(f.n)}`,
    );
  // A page never names a person who hasn't signed a model release: --allow-gaps can't send it.
  const unsignedNames = Object.keys(unsigned);
  if (unsignedNames.length) {
    for (const name of unsignedNames)
      output.error(
        `${name}: names ${andList((unsigned[name] as string[]).map(tagLeaf))} with no model release`,
      );
    output.error(
      [
        `${path}: ${count(unsignedNames.length, "file")} name people with no model release. Set each file's release once they sign one:`,
        `  media meta fix ${shown(folder)} --release unlimited`,
        "or take their Who tags off the files.",
      ].join("\n"),
    );
    output.summary(`${path}: ${countsText(countsOf(diff.steps))}. Nothing sent: no model release.`);
    return result(false, true);
  }
  const gapNames = Object.keys(gaps);
  if (gapNames.length) {
    const all = [...new Set(Object.values(gaps).flat())];
    for (const name of gapNames) output.error(`${name}: no ${andList(gaps[name] as string[])}`);
    if (flags["allow-gaps"] !== true) {
      output.error(
        [
          `${path}: ${count(gapNames.length, "file")} lack facts the site needs. Fill them with:`,
          ...gapFixes(shown(folder), all).map((c) => `  ${c}`),
          "or add --allow-gaps to send them anyway (a picture or film with no alt text stays a draft).",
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
    if (!newGear.length && !facts) {
      output.summary(`${path}: ${countsText(countsOf(diff.steps))}. Nothing to send.`);
      return result(false);
    }
    if (facts) showFacts(ctx, facts);
    const done = await goAhead(ctx, `No files to send. Bring ${path}'s gear up to date?`);
    if (done) {
      learnGear(shots, false);
      writeFacts(facts);
      writeRecord(
        path,
        withRun(item, ctx.line ?? "media sync", [
          ...newGear.map((g) => `new gear: ${g}`),
          ...factNotes(facts),
        ]),
      );
    }
    output.summary(
      `${path}: ${countsText(countsOf(diff.steps))}. ${done ? "Its gear is up to date." : dry ? "Dry run: nothing was changed." : "Nothing changed."}`,
    );
    return result(false);
  }
  if (facts) showFacts(ctx, facts);
  const question = up.length
    ? `Send ${count(up.length, "file")} to ${path}${todo.length > up.length ? ` and update ${todo.length - up.length} in its record` : ""}?`
    : `Update ${count(todo.length, "file")} in ${path}'s record?`;
  if (!(await goAhead(ctx, question))) {
    output.summary(
      `${path}: ${countsText(countsOf(diff.steps))}. ${dry ? "Dry run: nothing was sent." : "Nothing sent."}`,
    );
    return result(false);
  }

  // The record is written after each file, so a run that stops can be run again.
  learnTags(
    todo.flatMap((s) => fileTags((s.candidate as Upload).facts)),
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
      save(entryFor(s.candidate as Upload, s.n, madeOf(before), before, mode, item.kind));
    }
  const bar = output.progress(up.length, "sent");
  await pool(up, UPLOADS, async (s) => {
    const u = s.candidate as Upload;
    const made = await sendFile(tool, storage, fileKey(path as string, s.n), u, s.before);
    save(entryFor(u, s.n, made, s.before, mode, item.kind));
    bar.tick(u.name);
  });
  bar.done();
  // Toolkit and the album's facts change once every file is sent, with the run that says so.
  learnGear(shots, false);
  writeFacts(facts);
  const counts = countsOf(diff.steps);
  const ran = withRun(current, ctx.line ?? "media sync", [
    ...(newTags.length ? [`new tags: ${newTags.join(", ")}`] : []),
    ...newGear.map((g) => `new gear: ${g}`),
    ...factNotes(facts),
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
    `${path}: ${countsText(counts)}. Sent ${count(up.length, "file")}. Commit its record, and the site shows them on its next deploy.`,
  );
  return result(true);
};

const run = async (ctx: Context): Promise<number> => {
  const { output, flags } = ctx;
  const mode = text(flags, "tags-mode") ?? "add";
  if (!(TAG_MODES as readonly string[]).includes(mode))
    throw new UsageError(`--tags-mode is add, keep or replace, not "${mode}"`, HINT);
  const target = targetOf(text(flags, "to"), ctx.words);
  const gallery = target.path !== undefined && parseItemPath(target.path)?.kind === "gallery";
  if (flags["dev"] === true && !gallery)
    throw new UsageError(
      "public pictures have one bucket, so only client galleries take --dev: leave MEDIA_DRIVER unset to try a run, which writes to apps/web/public/media",
      HINT,
    );
  const named = paths(target.words, HINT);
  const files = gather(named);
  if (!files.length) throw new UsageError(`no files in ${target.words.join(", ")}`, HINT);
  if (gallery) {
    // A gallery's photos are matched by file name, and its gallery.yaml sits beside them, so they
    // come from one folder: two subfolders' p1.jpg would be one photo.
    const folders = [...new Set(files.map((f) => dirname(f)))];
    if (folders.length > 1)
      throw new UsageError(
        `a client gallery is sent from one folder, with no subfolders; these files are in ${count(folders.length, "folder")}: ${folders.map((f) => shown(f)).join(", ")}`,
        HINT,
      );
    const holder = folders[0] as string;
    const above = named.find((n) => statSync(n).isDirectory() && n !== holder);
    if (above !== undefined)
      throw new UsageError(
        `a client gallery is sent from the folder that holds its photos: ${shown(above)} has them in ${shown(holder)}, so name that folder`,
        HINT,
      );
    const client = clientFromEnv(flags["dev"] === true);
    const r = await withExifTool((tool) =>
      sendGallery(ctx, tool, client, files, target.path as string),
    );
    output.result({ storage: client.name, items: [r] });
    return EXIT.ok;
  }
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
  summary: "Send a folder's files to its item: match, select, show, ask, upload, record",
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
    "allow-gaps": {
      help: "Send pictures and films that lack a time, place or alt text, and list them",
    },
  },
  more: [
    "Each folder is its own item: the one whose record shares its files, the album named",
    "after the folder, or a new album. Nothing is removed: see media sync remove.",
    "",
    "Pictures go up as WebP at the site's widths; films as 1080p and 4K H.264 with a poster;",
    "PDFs as they are, with a cover; 3D, CAD and data files as they are. The select rule",
    "picks pictures only. Each item takes only its own kinds of file.",
    "",
    "Examples:",
    "  media sync ~/Pictures/Exports/Antarctica --to studio/albums/antarctica --dry-run",
    "  media sync ~/Pictures/Exports --rating 4+",
  ],
  run,
};
