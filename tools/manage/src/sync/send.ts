// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Sending folders' files to their items, in two steps. {@link planSync} reads the files, matches
 * them with each item's record by fingerprint (so the Mac keeps no state), keeps to the files
 * ticked for each item (ticked.ts) and works out what changes, sending nothing. {@link sendSync} then makes each
 * file's web copies (a picture's WebP sizes with only the published facts in them, a film's 1080p
 * and 4K copies and poster, a PDF's cover) and uploads them with the PDFs and other downloads as
 * they are, four at a time, writing the record after each, so a run that stops can be run again.
 *
 * Where a folder's files go: the item a run names; else the items the folder is attached to (its
 * routes); else the one whose record shares its files, the album named
 * after the folder, or a new album. A client gallery, by its page path `studio/clients/<name>`, gets its
 * photos the gallery's way (gallery.ts).
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, sep } from "node:path";
import { keys } from "@markurtz/media-contract/gallery";
import {
  downloadFile,
  filmFile,
  hdrFile,
  imageFile,
  posterFile,
} from "@markurtz/media-contract/files";
import {
  fileKey,
  fileNumber,
  ITEMS,
  itemPath,
  type FileKind,
  type MediaRecord,
  type Outcome,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { folderTitle, type Made as MadeItem, newItem, slugOf } from "../catalog/new.ts";
import { learnGear, newGearText, recordName, type Shot } from "../catalog/gear.ts";
import { factsWith, type FileEdit } from "../meta/edit.ts";
import type { Facts } from "../meta/facts.ts";
import { type AlbumFacts, albumFactsFor, factNotes, writeFacts } from "../catalog/album-gear.ts";
import { gearKey } from "@markurtz/media-contract/gear";
import { TAG_GROUPS, unreleased } from "@markurtz/media-contract/tags";
import { learnTags, listedTags, readTagLists, type TagLists } from "../catalog/labels.ts";
import { keepCover, startedRecord } from "../catalog/items.ts";
import {
  allRecords,
  emptyRecord,
  itemOf,
  journalFileEntry,
  logRun,
  setJournalAside,
  readRecord,
  recordPath,
  withFile,
  withRun,
  writeRecord,
  writeRecordAsync,
} from "../catalog/records.ts";
import { TAG_MODES } from "../catalog/set.ts";
import { gather } from "../meta/files.ts";
import { Gazetteer } from "../meta/places.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { byOf, checkStop, InputError, type Job, noDevHost, stepper } from "../shared/job.ts";
import { pool } from "../shared/pool.ts";
import { existing, withExifTool, withScratch } from "../shared/run.ts";
import { clientFromEnv, readJson } from "../shared/client.ts";
import { stoppable, storageFromEnv, type Storage } from "../storage.ts";
import { type GalleryPlan, planGallery, sendGallery, type GalleryResult } from "./gallery.ts";
import { MADE_FILE } from "./make/file.ts";
import {
  MADE,
  MADE_HDR,
  MADE_P3,
  makeCopies,
  againOf,
  forcedFrom,
  versionFor,
  writeCopies,
  type Copies,
  type Published,
} from "./make/image.ts";
import { makeCover, MADE_PDF } from "./make/pdf.ts";
import { filmArgs, MADE_VIDEO, makeFilm, type Probe } from "./make/video.ts";
import { changes, diffItem, matchItem, uploads, type Diff, type Step } from "./match.ts";
import { readFolder, type Readers } from "./read.ts";
import {
  cameraOf,
  entryFor,
  fileTags,
  gapsOf,
  LICENSE_URLS,
  unreleasedIn,
  isShot,
  madeOf,
  type Made,
  type Upload,
  WORD_FIELDS,
} from "./record.ts";
import { NO_ROUTES, type Routes } from "./settings.ts";
import { pinNumbers } from "./picks.ts";
import { notePrints, printsOf, tickedTest } from "./ticked.ts";

/** How many uploads run at once. */
export const UPLOADS = 4;

/** How each kind of file's web copies are made, which its version comes from. */
export const MADE_BY: Readonly<Record<FileKind, string>> = {
  image: MADE,
  video: MADE_VIDEO,
  pdf: MADE_PDF,
  file: MADE_FILE,
};

/** How a file's web copies are made: an HDR picture's its own way, as it gets HDR copies too. */
export const madeFor = (u: Pick<Upload, "kind" | "hdr" | "wide">): string => {
  if (u.kind !== "image") return MADE_BY[u.kind];
  const made = u.hdr === true ? MADE_HDR : MADE;
  return u.wide === true ? `${made}${MADE_P3}` : made;
};

/** Each kind of file in words, for the run's lines. */
const KIND_WORDS: Readonly<Record<FileKind, string>> = {
  image: "pictures",
  video: "films",
  pdf: "PDFs",
  file: "3D, CAD or data files",
};

/** How many steps had each outcome, leaving out outcomes none had. */
export const countsOf = (steps: readonly Step[]): Partial<Record<Outcome, number>> => {
  const out: Partial<Record<Outcome, number>> = {};
  for (const s of steps) out[s.outcome] = (out[s.outcome] ?? 0) + 1;
  return out;
};

export { withFile } from "../catalog/records.ts";

/**
 * How often a sync writes the record while it sends: after this many files, or this many ms,
 * whichever comes first. Between writes each file's entry is kept in the record's journal. The
 * tests set it lower.
 */
export const WRITE_EVERY: { files: number; ms: number } = { files: 200, ms: 30_000 };

/** A picture's or PDF cover's copies as the record keeps them. */
const madeFromCopies = (version: string, c: Copies): Made => ({
  version,
  width: c.width,
  height: c.height,
  widths: c.files.map((f) => f.width),
  ...(c.hdr?.length ? { hdr: true as const } : {}),
  preview: c.preview,
});

/** Puts a picture's or PDF cover's WebP copies on the host, and an HDR picture's HDR copies. */
const putWidths = async (storage: Storage, key: string, version: string, c: Copies) => {
  for (const f of c.files)
    // oxlint-disable-next-line no-await-in-loop -- one file's copies go up in turn
    await storage.put(imageFile(key, version, f.width), { path: f.file }, "image/webp");
  for (const f of c.hdr ?? [])
    // oxlint-disable-next-line no-await-in-loop -- one file's copies go up in turn
    await storage.put(hdrFile(key, version, f.width), { path: f.file }, "image/jpeg");
};

/** The fields of a file's record entry its web copies carry, beside its camera's own tags. */
const PUBLISHED = [
  "taken",
  ...WORD_FIELDS,
  "tags",
  "creator",
  "credit",
  "copyright",
  "license",
  "software",
] as const satisfies readonly (keyof RecordFile)[];

/**
 * A record entry with the tags the site's lists lack taken off, unless it had them already: they
 * stay off its record and its copies until they are added, so the site still builds and a tag
 * waiting is no change.
 */
const listedOnly = (e: RecordFile, lists: TagLists, before?: RecordFile): RecordFile => {
  const { tags: _, ...rest } = e;
  const tags = listedTags(e.tags, lists, before?.tags);
  return tags ? { ...rest, tags } : rest;
};

/** What a picture's or film's copies say, from its record entry: its place without the pin too. */
export const publishedOf = (entry: RecordFile): string => {
  const { pin: _, ...place } = entry.place ?? {};
  return JSON.stringify([...PUBLISHED.map((k) => entry[k] ?? null), place]);
};

/**
 * A file's version: from its fingerprint and the way its copies are made, and for a picture or
 * film what its copies say too, so a changed word, tag or place sends new copies.
 *
 * @param entry Its record entry, as the run will write it.
 */
export const versionOf = (
  u: Pick<Upload, "fingerprint" | "kind" | "hdr" | "wide">,
  entry: RecordFile,
): string =>
  versionFor(u.fingerprint, isShot(u.kind) ? `${madeFor(u)}\n${publishedOf(entry)}` : madeFor(u));

/** The words and rights fields a record entry gives the copies' facts. */
const RECORDED = [...WORD_FIELDS, "creator", "credit", "copyright"] as const;

/** A file's facts with its words and rights as its record entry has them. */
const recordedFacts = (u: Upload, entry: RecordFile): Facts => {
  const facts: Facts = { ...u.facts };
  for (const k of RECORDED) {
    const v = entry[k];
    if (v === undefined) delete facts[k];
    else facts[k] = v;
  }
  return facts;
};

/** What the copies say beyond the facts, from the record entry: the license as its address. */
export const publishedMore = (entry: RecordFile): Published => ({
  license: entry.license && LICENSE_URLS[entry.license],
  tags: entry.tags,
  software: entry.software,
});

/**
 * Makes one file's web copies and puts them on the host.
 *
 * @param entry Its record entry as the run will write it (its copies aside), which the copies
 *   say.
 * @param over The version it has now, on a run forced over the same copies.
 * @returns Its web copies as the record keeps them.
 */
export const sendFile = async (
  tool: ExifTool,
  storage: Storage,
  key: string,
  u: Upload,
  entry: RecordFile,
  /** The version its copies have now, when sent again by force: they get another. */
  over?: string,
  /** Stops an encode or a conversion in flight when the run is stopped. */
  signal?: AbortSignal,
): Promise<Made> => {
  const made = versionOf(u, entry);
  const version = over !== undefined && forcedFrom(over, made) ? againOf(over) : made;
  if (u.kind === "file") {
    await storage.put(downloadFile(key, version, u.name), { path: u.file }, u.type as string);
    return { version, bytes: u.bytes, type: u.type as string };
  }
  return withScratch("manage-sync", (dir) =>
    sendMade(tool, storage, key, u, entry, version, dir, signal),
  );
};

/** Makes a film's, picture's or PDF's copies in a scratch folder and puts them on the host. */
const sendMade = async (
  tool: ExifTool,
  storage: Storage,
  key: string,
  u: Upload,
  entry: RecordFile,
  version: string,
  dir: string,
  signal: AbortSignal | undefined,
): Promise<Made> => {
  if (u.kind === "video") {
    const film = await makeFilm(u.file, u.probe as Probe, dir, signal);
    await writeCopies(
      tool,
      u.file,
      filmArgs(u.info, recordedFacts(u, entry), publishedMore(entry)),
      film.copies.map((c) => c.file),
    );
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
    const copies = await makeCopies(
      tool,
      u.file,
      recordedFacts(u, entry),
      dir,
      publishedMore(entry),
      { hdr: u.hdr === true, wide: u.wide === true, signal },
    );
    await putWidths(storage, key, version, copies);
    return madeFromCopies(version, copies);
  }
  // Its cover is drawn first: a PDF whose cover can't be drawn leaves nothing on the host.
  const cover = await makeCover(u.file, dir, signal);
  await storage.put(downloadFile(key, version, u.name), { path: u.file }, "application/pdf");
  await putWidths(storage, key, version, cover);
  return { ...madeFromCopies(version, cover), pages: u.pages, bytes: u.bytes };
};

/** How a run's files join the record's tags. */
export type TagMode = (typeof TAG_MODES)[number];

/** What a sync is asked to do. */
export interface SyncInput {
  /** The item everything goes to, by its page path. */
  readonly to?: string;
  /** How the files' tags join the record's: add (the default), keep or replace. */
  readonly tagsMode?: TagMode;
  /** Send pictures and films that lack a time, place or alt text (each stays a draft without alt text). */
  readonly allowGaps?: boolean;
  /** Where each folder goes when no item is named: the folders' routes. */
  readonly routes?: Routes;
  /**
   * Send every matched file again: one that would be the same, renamed or have only its details
   * changed is repaired instead, so its web copies go up anew.
   */
  readonly force?: boolean;
  /**
   * Hold back each file that can't go (a person named with no release, or facts the site needs
   * when gaps aren't allowed) and send the rest, instead of sending nothing. The app's Sync does.
   */
  readonly holdBlocked?: boolean;
  /**
   * The files are a few added by hand (a picture dropped on its place), not an item's folder: the
   * record's other files aren't counted missing.
   */
  readonly added?: boolean;
  /**
   * Edits of the files that wait to be written: each picture goes up with its facts as they will
   * read once they are, and its files stay as they are.
   */
  readonly held?: readonly FileEdit[];
  /**
   * Edits that waited and were dropped: what they set comes from the files again, not from the
   * record the copies made with them wrote, so a Discard takes them off the site too.
   */
  readonly dropped?: readonly FileEdit[];
}

/** A file held back from a run, and why: as the Sync preview lists it, unticked. */
export interface Held {
  readonly name: string;
  readonly file: string;
  readonly outcome: Outcome;
  /** Why, such as "no alt text" or "no release for Alex". */
  readonly why: readonly string[];
}

/** Words a file's own facts would put on the site in place of other words there. */
export interface WordsReplaced {
  readonly field: (typeof WORD_FIELDS)[number];
  /** What the site has now. */
  readonly site: string;
  /** What the file says; empty when it says nothing. */
  readonly file: string;
}

/** One step of a run as the app shows it: a file's outcome and number. */
export interface StepView {
  readonly outcome: Outcome;
  readonly n: number;
  readonly name: string;
  /** A renamed file's name before. */
  readonly was?: string;
  /** The site's words this step replaces with the file's, so a preview names each. */
  readonly replaces?: readonly WordsReplaced[];
}

/** The site's words that an entry as a run would write it replaces. */
const wordsReplaced = (before: RecordFile, next: RecordFile): WordsReplaced[] =>
  WORD_FIELDS.flatMap((field) => {
    const site = before[field];
    return site && site !== next[field] ? [{ field, site, file: next[field] ?? "" }] : [];
  });

/** What a run will do to one item, worked out and sent nothing. */
export interface ItemPlan {
  readonly kind: "item";
  readonly path: string;
  /** The folder its files are in. */
  readonly folder: string;
  /** The album this run makes first, when no item has these files. */
  readonly makes?: MadeItem;
  /**
   * Set at an item's first Sync (the site has its file, but nothing has been sent to it): whether
   * its pictures go live or start as drafts, as its own file says.
   */
  readonly starts?: "live" | "draft";
  readonly steps: readonly StepView[];
  /** Files held back for what they lack, when the run holds those back and sends the rest. */
  readonly held: readonly Held[];
  readonly counts: Partial<Record<Outcome, number>>;
  /** How many of the folder's pictures aren't ticked. */
  readonly leftOut: number;
  /** Published files no longer ticked: they stay until removed by name. */
  readonly notPassing: readonly number[];
  /** Each file that doesn't go, and why. */
  readonly kept: readonly string[];
  /** Facts the site needs that files lack, by file name. */
  readonly gaps: Readonly<Record<string, readonly string[]>>;
  /** People named with no model release, by file name. */
  readonly unreleased: Readonly<Record<string, readonly string[]>>;
  readonly newTags: readonly string[];
  /** Cameras and lenses of the files that change that Toolkit doesn't list, to add by hand. */
  readonly newGear: readonly string[];
  /** The album's empty camera and lenses facts the run fills. */
  readonly albumFacts: Readonly<Record<string, string>>;
  /** Whether the run sends every file again (Force). */
  readonly forced: boolean;
  /** Why nothing can go: a person with no release, or gaps the run doesn't allow. */
  readonly blocked?: "release" | "gaps";
  /** What sending needs. */
  readonly diff: Diff<Upload>;
  readonly record: MediaRecord;
  readonly facts: AlbumFacts | undefined;
  readonly tagsMode: TagMode;
}

/** What a run will do: each item's plan, each client gallery's, and the host. */
export interface SyncPlan {
  readonly host: string;
  readonly items: readonly (ItemPlan | GalleryPlan)[];
  /**
   * What the plan was made from, as it was: each file's size and modified time, each record's and
   * each gallery.json's contents. Sending refuses if any changed since.
   */
  readonly stamps: Readonly<Record<string, string>>;
}

/** A text's short fingerprint. */
const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");

/** A gallery page's stamp, from its gallery.json as read. */
const pageStamp = (page: unknown): string =>
  page === undefined ? "none" : hashOf(JSON.stringify(page));

/**
 * What each part of a plan was made from (see {@link SyncPlan.stamps}), as it is now. A plan being
 * made stamps a gallery by the copy it read (`made`), so a change while it is made is seen.
 */
const stampsOf = async (
  files: readonly string[],
  items: readonly (ItemPlan | GalleryPlan)[],
  job: Job = {},
  made = false,
): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const f of files) {
    const at = statSync(f, { throwIfNoEntry: false });
    out[f] = at ? `${at.size} ${at.mtimeMs}` : "gone";
  }
  for (const p of items)
    if (p.kind === "item") {
      const file = recordPath(p.path);
      out[`record ${p.path}`] = existsSync(file) ? hashOf(readFileSync(file, "utf8")) : "none";
    } else {
      const { storage } = job.client ?? clientFromEnv(p.dev);
      out[`gallery ${p.path}`] = pageStamp(
        // oxlint-disable-next-line no-await-in-loop -- a gallery or two, one at a time
        made ? p.previous : await readJson<unknown>(storage, keys.gallery(p.id)),
      );
    }
  return out;
};

/** What sending one item did. */
export interface ItemResult {
  readonly path: string;
  readonly counts: Partial<Record<Outcome, number>>;
  /** How many files went up. */
  readonly sent: number;
  /** Whether its record (or Toolkit, or the album's facts) changed. */
  readonly written: boolean;
}

/** One item's files: those of its folders, of which its ticked ones go. */
interface Target {
  readonly files: readonly string[];
  readonly to?: string;
}

/**
 * Where a run's files go: everything to the item named, else each folder by its routes (an
 * attached folder's routes cover the folders beneath it). Folders that go to one item go
 * together, so an item is planned once.
 */
const targetsOf = (
  files: readonly string[],
  to: string | undefined,
  routes: Routes = NO_ROUTES,
): Target[] => {
  const byFolder = new Map<string, string[]>();
  for (const f of files) byFolder.set(dirname(f), [...(byFolder.get(dirname(f)) ?? []), f]);
  const each = [...byFolder].flatMap(([folder, own]): Target[] => {
    if (to !== undefined) return [{ files: own, to: itemOf(to).path }];
    const going = routes(folder);
    if (!going.length) return [{ files: own }];
    return going.map((r) => ({ files: own, to: itemOf(r.item).path }));
  });
  const out: Target[] = [];
  for (const t of each) {
    const same = t.to === undefined ? -1 : out.findIndex((o) => o.to === t.to);
    if (same < 0) out.push(t);
    else out[same] = { files: [...(out[same] as Target).files, ...t.files], to: t.to as string };
  }
  return out;
};

/** A folder as read, each picture's facts as the edits waiting for its files will leave them. */
export const withHeldEdits = <T extends { readonly uploads: readonly Upload[] }>(
  read: T,
  held: readonly FileEdit[] | undefined,
): T =>
  held?.length
    ? Object.assign({}, read, {
        uploads: read.uploads.map((u) =>
          u.kind === "image" || u.kind === "video"
            ? Object.assign({}, u, { facts: factsWith(u.facts, [u.file], held) })
            : u,
        ),
      })
    : read;

/**
 * The record fields an edit's facts are written as, each of which a record keeps from before when
 * the file says nothing: the words, who made it and the release.
 */
const KEPT_FIELDS = [
  "title",
  "headline",
  "caption",
  "alt",
  "creator",
  "credit",
  "copyright",
  "release",
] as const;

/** The record fields an edit changed, which come from the file again once it is dropped. */
const fieldsOf = (e: FileEdit): string[] => {
  const facts = [...Object.keys(e.set ?? {}), ...(e.clear ?? [])];
  const tags =
    e.add?.length ||
    e.remove?.length ||
    facts.some((k) => (TAG_GROUPS as readonly string[]).includes(k));
  return [
    ...facts.filter((k) => (KEPT_FIELDS as readonly string[]).includes(k)),
    ...(tags ? ["tags"] : []),
  ];
};

/**
 * A record with what the dropped edits set taken out of its entries for their files: their words,
 * rights and release and, for a tag added, taken away or set, the tags, so each comes from the
 * file again. A file's entry is the one of its pixels, else of its name. An edit of a fact the
 * record keeps none of (a place, a time) takes nothing out.
 *
 * @returns The record, and the files whose alt text went with an edit (`altUndone`): each goes as
 *   a draft, off the site, without counting as a picture that lacks its alt text.
 */
export const withoutDropped = (
  record: MediaRecord,
  read: readonly Upload[],
  dropped: readonly FileEdit[] | undefined,
): { readonly record: MediaRecord; readonly altUndone: ReadonlySet<string> } => {
  if (!dropped?.length) return { record, altUndone: new Set() };
  const entryOf = (u: Upload): RecordFile | undefined =>
    record.files.find((f) => u.fingerprint !== undefined && f.fingerprint === u.fingerprint) ??
    record.files.find((f) => f.name.toLowerCase() === u.name.toLowerCase());
  const forget = new Map<number, Set<string>>();
  const altUndone = new Set<string>();
  for (const e of dropped) {
    const fields = fieldsOf(e);
    if (!fields.length) continue;
    for (const u of read.filter((x) => e.files.includes(x.file))) {
      const entry = entryOf(u);
      if (!entry) continue;
      forget.set(entry.n, new Set([...(forget.get(entry.n) ?? []), ...fields]));
      if (fields.includes("alt")) altUndone.add(u.file);
    }
  }
  if (!forget.size) return { record, altUndone };
  return {
    record: Object.assign({}, record, {
      files: record.files.map((f) => {
        const gone = forget.get(f.n);
        if (!gone) return f;
        return Object.fromEntries(Object.entries(f).filter(([k]) => !gone.has(k))) as RecordFile;
      }),
    }),
    altUndone,
  };
};

/**
 * The people a file would name with no release: for a file the run leaves as it is, those its
 * record names now, which is what the page shows; for one that changes, those its entry would.
 */
const unreleasedAt = (
  u: Upload,
  s: { readonly n: number; readonly before?: RecordFile | undefined; readonly outcome: Outcome },
  mode: (typeof TAG_MODES)[number],
): string[] =>
  s.outcome === "same" && s.before
    ? isShot(u.kind)
      ? unreleased(s.before)
      : []
    : unreleasedIn(u, s.n, s.before, mode);

/**
 * How a plan names each file: by its name, or, where two of its files share one, with the folder
 * each is in before it (`Day 2/IMG_0001.jpg`).
 */
const shownNames = (files: readonly Upload[]): ((file: string) => string) => {
  const count = new Map<string, number>();
  for (const u of files) count.set(u.name, (count.get(u.name) ?? 0) + 1);
  return (file) =>
    (count.get(basename(file)) ?? 0) > 1
      ? `${basename(dirname(file))}/${basename(file)}`
      : basename(file);
};

/** Whether a target is a client gallery. */
const isGallery = (t: Target): boolean => t.to !== undefined && itemOf(t.to).kind === "gallery";

/** Plans one item's files. */
const planItem = async (
  readers: Readers,
  storage: Storage,
  target: Target,
  input: SyncInput,
): Promise<ItemPlan> => {
  const mode = input.tagsMode ?? "add";
  const folder = dirname(target.files[0] as string);
  const read = withHeldEdits(await readFolder(readers, target.files), input.held);
  // Which item: the one named, else the one sharing these files, else the folder's album.
  let path = target.to ?? matchItem(allRecords(), read.uploads);
  // An item the site has a file for starts from an empty record at its first Sync.
  const sent = path === undefined ? undefined : readRecord(path);
  const started = path === undefined || sent ? undefined : startedRecord(path);
  let record = sent ?? started;
  let makes: MadeItem | undefined;
  if (target.to !== undefined && !record)
    throw new InputError(`${target.to} has no record: make the item first`);
  if (path === undefined) {
    path = itemPath("album", slugOf(folderTitle(basename(folder))));
    record = readRecord(path);
    if (!record) {
      makes = await newItem({ kind: "album", from: folder }, { dryRun: true });
      record = emptyRecord("album", false);
    }
  }
  const { record: item, altUndone } = withoutDropped(
    record as MediaRecord,
    read.uploads,
    input.dropped,
  );
  const takes = ITEMS[item.kind].takes;
  const kept = [
    ...read.kept,
    ...read.uploads
      .filter((u) => !takes.includes(u.kind))
      .map(
        (u) =>
          `${u.file}: ${/^[aeiou]/.test(item.kind) ? "an" : "a"} ${item.kind} takes no ${KIND_WORDS[u.kind]}, so it stays`,
      ),
  ].toSorted();
  // Only what is ticked goes: pictures, films, PDFs and downloads alike.
  const ticked = tickedTest(path, undefined, undefined, printsOf(read.uploads));
  const candidates = read.uploads
    .filter((u) => takes.includes(u.kind))
    // A copy: the read is the app's to keep, and another item's plan of the same folder.
    .map((u) => Object.assign({}, u, { passes: ticked(u) }));
  const hosted = new Set(await storage.list(`${path}/`));
  const lists: TagLists = readTagLists();
  /** A known file's entry as the run would write it: a tag the lists lack stays off it. */
  const entryOf = (c: Upload, before: RecordFile): RecordFile =>
    listedOnly(entryFor(c, before.n, madeOf(before), before, mode, item.kind), lists, before);
  const whole: Diff<Upload> = diffItem(path, item, candidates, {
    version: versionOf,
    entry: entryOf,
    hosted: (k) => hosted.has(k),
    force: input.force === true,
    added: input.added === true,
  });
  // By file, not by name: two folders of one album can each hold a file of one name.
  const allGaps = new Map<string, string[]>();
  for (const s of whole.steps.filter((x) => changes(x.outcome))) {
    const g = gapsOf(s.candidate as Upload, s.before, item.kind);
    if (g.length) allGaps.set((s.candidate as Upload).file, g);
  }
  // Every file that goes, changed or not, as its record will have it: tags set with catalog set
  // count too.
  const allUnsigned = new Map<string, string[]>();
  for (const s of whole.steps) {
    const u = s.candidate as Upload | undefined;
    const who = u ? unreleasedAt(u, s, mode) : [];
    if (who.length) allUnsigned.set((u as Upload).file, who);
  }
  // Held back, when asked: a changed file that can't go stays out, and the rest go.
  const held: Held[] = [];
  if (input.holdBlocked === true)
    for (const s of whole.steps) {
      const u = s.candidate as Upload | undefined;
      if (!u || !changes(s.outcome)) continue;
      const why = [
        ...(input.allowGaps === true ? [] : (allGaps.get(u.file) ?? []).map((g) => `no ${g}`)),
        ...(allUnsigned.get(u.file) ?? []).map((w) => `no release for ${w}`),
      ];
      // One whose alt text came off with a dropped edit goes anyway, a draft off the site, so
      // the words leave the site with the edit.
      if (altUndone.has(u.file) && why.every((w) => w === "no alt text")) continue;
      if (why.length) held.push({ name: u.name, file: u.file, outcome: s.outcome, why });
    }
  const out = new Set(held.map((h) => h.file));
  const diff: Diff<Upload> = out.size
    ? { ...whole, steps: whole.steps.filter((s) => !out.has((s.candidate as Upload)?.file)) }
    : whole;
  // As the plan names them: a file by its name, or with its folder where two share a name.
  const shown = shownNames(candidates);
  // A draft for a dropped edit lacks its alt text by design: no gap that blocks the run.
  const gaps = Object.fromEntries(
    [...allGaps]
      .filter(
        ([file, g]) => !out.has(file) && !(altUndone.has(file) && g.every((w) => w === "alt text")),
      )
      .map(([file, g]) => [shown(file), g]),
  );
  const unsigned = Object.fromEntries(
    [...allUnsigned].filter(([file]) => !out.has(file)).map(([file, who]) => [shown(file), who]),
  );
  const todo = diff.steps.filter((s) => changes(s.outcome));
  const newTags = learnTags(
    todo.flatMap((s) => fileTags((s.candidate as Upload).facts)),
    true,
  );
  // What the record names once this run is done: changed files as they are now, the rest as
  // recorded (so a run after one that stopped partway still adds their gear), and the published
  // files no longer ticked, which stay on the site until removed.
  const shots: Shot[] = [
    ...diff.steps.flatMap((s): Shot[] => {
      const u = s.candidate as Upload | undefined;
      if (u && changes(s.outcome))
        return isShot(u.kind) ? [{ camera: cameraOf(u.info), lens: u.info?.lens }] : [];
      return s.before ? [s.before] : [];
    }),
    ...diff.notPassing,
  ];
  // Toolkit is a page of its own: gear it lacks is only listed, for the files that change.
  const changed = new Set(
    todo
      .map((s) => s.candidate as Upload)
      .flatMap((u) => (isShot(u.kind) ? [cameraOf(u.info), u.info?.lens] : []))
      .filter((n): n is string => !!n)
      .map(gearKey),
  );
  const newGear = learnGear(shots, true)
    .filter((g) => changed.has(gearKey(g.name)))
    .map(newGearText);
  const facts =
    item.kind === "album"
      ? albumFactsFor(
          path,
          shots.map((x) => ({ camera: recordName(x.camera), lens: recordName(x.lens) })),
        )
      : undefined;
  // A page never names a person who hasn't signed a model release: allowing gaps can't send it.
  const blocked = Object.keys(unsigned).length
    ? "release"
    : Object.keys(gaps).length && input.allowGaps !== true
      ? "gaps"
      : undefined;
  return {
    kind: "item",
    path,
    folder,
    ...(makes ? { makes } : {}),
    ...(started ? { starts: started.draft ? ("draft" as const) : ("live" as const) } : {}),
    held,
    steps: diff.steps.map((s) => {
      const replaces =
        s.candidate && s.before && changes(s.outcome)
          ? wordsReplaced(s.before, entryOf(s.candidate, s.before))
          : [];
      return {
        outcome: s.outcome,
        n: s.n,
        name: (s.candidate ?? (s.before as RecordFile)).name,
        ...(s.outcome === "renamed" ? { was: (s.before as RecordFile).name } : {}),
        ...(replaces.length ? { replaces } : {}),
      };
    }),
    counts: countsOf(diff.steps),
    leftOut: diff.leftOut,
    notPassing: diff.notPassing.map((f) => f.n),
    kept,
    gaps,
    unreleased: unsigned,
    newTags,
    newGear,
    albumFacts: facts?.changed ?? {},
    forced: input.force === true,
    ...(blocked ? { blocked } : {}),
    diff,
    record: item,
    facts,
    tagsMode: mode,
  };
};

/**
 * Works out what a sync of some files and folders will do, sending nothing.
 *
 * @param readers How the files are read: the app's, which answer from its caches; else an
 *   exiftool of the run's own.
 * @throws InputError for a request that can't be sent as asked.
 */
export const planSync = async (
  paths: readonly string[],
  input: SyncInput = {},
  job: Job = {},
  readers?: Omit<Readers, "places"> & Partial<Pick<Readers, "places">>,
): Promise<SyncPlan> => {
  const mode = input.tagsMode ?? "add";
  if (!TAG_MODES.includes(mode))
    throw new InputError(`tags join as add, keep or replace, not "${mode}"`);
  const files = gather(existing(paths));
  if (!files.length) throw new InputError(`no files in ${paths.join(", ")}`);
  // Each file as it is before it is read: one exported again while the plan is made no longer
  // matches, so its new pixels never go up under the facts read from its old ones.
  const asRead = await stampsOf(files, []);
  const targets = targetsOf(files, input.to, input.routes);
  // A gallery's photos are named by the folder that holds them, not a folder above it.
  for (const t of targets.filter(isGallery)) {
    const holder = dirname(t.files[0] as string);
    // Another folder named beside it is not above it.
    const above = existing(paths).find(
      (n) => statSync(n).isDirectory() && holder.startsWith(`${n}${sep}`),
    );
    if (above !== undefined && t.files.every((f) => dirname(f) === holder))
      throw new InputError(
        `a client gallery is sent from the folder that holds its photos: ${above} has them in ${holder}, so name that folder`,
      );
  }
  const pub = targets.find((t) => !isGallery(t));
  if (pub) noDevHost(job, `sending ${pub.to ?? "public pictures"}`);
  // The public host is set up only for a run that sends to it: a gallery has its own.
  const storage = pub ? storageFromEnv() : undefined;
  const step = stepper(job, targets.length);
  const planAll = async (read: Readers): Promise<(ItemPlan | GalleryPlan)[]> => {
    const out: (ItemPlan | GalleryPlan)[] = [];
    for (const t of targets) {
      /* oxlint-disable no-await-in-loop -- one item at a time, one exiftool */
      out.push(
        isGallery(t)
          ? await planGallery(
              read.tool,
              t.files,
              t.to as string,
              { ...input, force: input.force },
              job,
            )
          : await planItem(read, storage as Storage, t, input),
      );
      /* oxlint-enable no-await-in-loop */
      step(t.to ?? dirname(t.files[0] as string));
    }
    return out;
  };
  const items = readers
    ? await planAll({ ...readers, places: readers.places ?? new Gazetteer(readers.tool) })
    : await withExifTool((tool) => planAll({ tool, places: new Gazetteer(tool) }));
  const seen = new Map<string, string>();
  for (const p of items) {
    const was = seen.get(p.path);
    if (was !== undefined)
      throw new InputError(
        `${was} and ${p.folder} both go to ${p.path}: send them one at a time, or attach each folder to its item`,
      );
    seen.set(p.path, p.folder);
  }
  const host = (storage ?? (job.client ?? clientFromEnv(job.dev === true)).storage).name;
  return { host, items, stamps: { ...(await stampsOf([], items, job, true)), ...asRead } };
};

/** Fills the album's empty camera and lenses facts when no file changes. */
const updateGear = (plan: ItemPlan, job: Job): ItemResult => {
  const result = { path: plan.path, counts: plan.counts, sent: 0 };
  if (!Object.keys(plan.albumFacts).length) return { ...result, written: false };
  writeFacts(plan.facts);
  const ran = withRun(plan.record, byOf(job, "sync"), factNotes(plan.facts));
  writeRecord(plan.path, ran);
  logRun(plan.path, ran.runs[0] as (typeof ran.runs)[0]);
  return { ...result, written: true };
};

/**
 * An item's record as sending its plan leaves it: each file that goes in its place, with no web
 * copies yet. Pages are checked against it before anything goes. A plan that sends nothing
 * leaves the record as it is.
 */
export const recordAfter = (plan: ItemPlan): MediaRecord => {
  if (plan.blocked) return plan.record;
  let record = plan.record;
  for (const s of plan.diff.steps)
    if (changes(s.outcome))
      record = withFile(
        record,
        entryFor(
          s.candidate as Upload,
          s.n,
          s.before ? madeOf(s.before) : { version: "" },
          s.before,
          plan.tagsMode,
          plan.record.kind,
        ),
      );
  return record;
};

/** Each of a record's files' numbers, by its fingerprint. */
const numbersOf = (record: MediaRecord): Map<string, number> =>
  new Map(record.files.map((f) => [f.fingerprint, f.n] as const));

/** Sends one item's plan. */
const sendItem = async (
  tool: ExifTool,
  storage: Storage,
  plan: ItemPlan,
  job: Job,
): Promise<ItemResult> => {
  const { diff, path, tagsMode: mode } = plan;
  const todo = diff.steps.filter((s) => changes(s.outcome));
  // Checked again here, whatever the plan says: a page never names a person with no release.
  const unsigned = diff.steps.some(
    (s) => s.candidate && unreleasedAt(s.candidate as Upload, s, mode).length,
  );
  if (plan.blocked || unsigned)
    return { path: plan.path, counts: plan.counts, sent: 0, written: false };
  if (!todo.length) return updateGear(plan, job);
  if (plan.makes) await newItem({ kind: "album", from: plan.folder }, job);
  const item = readRecord(path) ?? plan.record;
  // A page with no cover chosen keeps the one it shows, whatever comes before it.
  keepCover(path, item, recordAfter({ ...plan, record: item }));
  const lists = readTagLists();
  // Each file's entry goes to the record's journal as it is sent, and the record is written now
  // and then, so a run that stops can be run again without the record growing slower to write.
  // A tag the site's lists lack stays off it (see holdUnlisted) until the album's page adds it.
  let current: MediaRecord = item;
  let unwritten = 0;
  let since = Date.now();
  let writing: Promise<void> = Promise.resolve();
  // Each write holds the files journalled so far, set aside: those sent while it is written
  // stay in the journal until the next.
  const write = (): Promise<void> => {
    const now = current;
    const aside = setJournalAside(path) ?? null;
    unwritten = 0;
    since = Date.now();
    // After the write before it, whether that one landed or not: a write that failed is said
    // by the save that asked for it, and never stands in the way of the next.
    writing = writing.catch(() => undefined).then(() => writeRecordAsync(path, now, aside));
    return writing;
  };
  const save = async (f: RecordFile): Promise<void> => {
    current = withFile(current, f);
    journalFileEntry(path, f);
    unwritten += 1;
    if (unwritten >= WRITE_EVERY.files || Date.now() - since >= WRITE_EVERY.ms) await write();
  };
  const up = todo.filter((s) => uploads(s.outcome));
  let went = 0;
  try {
    for (const s of todo)
      if (!uploads(s.outcome)) {
        const before = s.before as RecordFile;
        // oxlint-disable-next-line no-await-in-loop -- in order, each into the journal
        await save(
          listedOnly(
            entryFor(s.candidate as Upload, s.n, madeOf(before), before, mode, item.kind),
            lists,
            before,
          ),
        );
      }
    const step = stepper(job, up.length);
    await pool(up, UPLOADS, async (s) => {
      const u = s.candidate as Upload;
      checkStop(job);
      const entry = (made: Made): RecordFile =>
        listedOnly(entryFor(u, s.n, made, s.before, mode, item.kind), lists, s.before);
      // Forced over the same pixels, its copies take another version, so caches fetch them anew.
      const over = plan.forced && s.outcome === "repaired" ? s.before?.version : undefined;
      const made = await sendFile(
        tool,
        storage,
        fileKey(path, s.n),
        u,
        entry({ version: "" }),
        over,
        job.signal,
      );
      await save(entry(made));
      went += 1;
      step(u.name);
    });
  } catch (error) {
    // What was sent is written before the run stops, with a run that says how far it got, so the
    // record says so at once; the journal stays until that write lands.
    await Promise.allSettled([writing]);
    if (!went && !unwritten) throw error;
    current = withRun(current, byOf(job, "sync"), [
      `stopped after ${went} of ${up.length} files: ${(error as Error).message.split("\n")[0]}`,
    ]);
    logRun(path, current.runs[0] as (typeof current.runs)[0]);
    // The page's picks by fingerprint take the numbers of what did go, once the record has them.
    await Promise.allSettled([write().then(() => pinNumbers(path, numbersOf(current)))]);
    throw error;
  }
  await writing;
  // The album's empty facts are filled once every file is sent, with the run that says so.
  writeFacts(plan.facts);
  const notes = [
    ...(plan.newTags.length ? [`new tags: ${plan.newTags.join(", ")}`] : []),
    ...plan.newGear.map((g) => `gear not on Toolkit: ${g}`),
    ...factNotes(plan.facts),
    ...(Object.keys(plan.gaps).length
      ? [`sent with gaps: ${Object.keys(plan.gaps).join(", ")}`]
      : []),
  ];
  const ran = withRun(current, byOf(job, "sync"), notes, undefined, plan.counts);
  await writeRecordAsync(path, ran);
  // The run in full, each file's outcome with it, is kept on this machine, not in the record.
  logRun(path, {
    ...(ran.runs[0] as (typeof ran.runs)[0]),
    files: Object.fromEntries(diff.steps.map((s) => [fileNumber(s.n), s.outcome])),
  });
  notePrints(
    path,
    diff.steps.flatMap((s) => {
      const u = s.candidate as Upload | undefined;
      return u ? [{ file: u.file, name: u.name, fingerprint: u.fingerprint }] : [];
    }),
  );
  // A pick the page made by fingerprint, before the picture had its number, takes the number:
  // every file the record has, so one a run that stopped had sent takes its number too.
  await pinNumbers(path, numbersOf(ran));
  return { path, counts: plan.counts, sent: up.length, written: true };
};

/**
 * Sends what a plan says: each item's files, then its record; each gallery's photos. An item the
 * plan blocked sends nothing. The records change in this repo: commit them, and the site shows
 * the files on its next deploy.
 */
export const sendSync = async (
  plan: SyncPlan,
  job: Job = {},
): Promise<(ItemResult | GalleryResult)[]> => {
  const now = await stampsOf(
    Object.keys(plan.stamps).filter((k) => !/^(?:record|gallery) /.test(k)),
    plan.items,
    job,
  );
  const moved = Object.keys(plan.stamps).filter((k) => plan.stamps[k] !== now[k]);
  if (moved.length)
    throw new InputError(
      `changed since the preview, so nothing was sent: ${moved.join(", ")}; look again`,
    );
  job.begin?.();
  return withExifTool(async (tool) => {
    // Stop cuts off an upload, an encode or a zip in flight, not only the next.
    const storage = plan.items.some((p) => p.kind === "item")
      ? stoppable(storageFromEnv(), job.signal)
      : undefined;
    const out: (ItemResult | GalleryResult)[] = [];
    for (const p of plan.items) {
      /* oxlint-disable no-await-in-loop -- one item at a time */
      const sent =
        p.kind === "item"
          ? await sendItem(tool, storage as Storage, p, job)
          : await sendGallery(tool, p, job);
      /* oxlint-enable no-await-in-loop */
      out.push(sent);
    }
    return out;
  });
};
