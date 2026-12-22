// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The albums the drop-down lists, cloud first: every item with a record, every item the site has
 * a file for (with no media sent yet), and every client gallery in the bucket; each with its
 * section, title, count, cover and the folders attached to it.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { parse } from "yaml";
import type { Gallery } from "@markurtz/media-contract/gallery";
import { type MediaRecord, shownFiles } from "@markurtz/media-contract/records";
import { firstDay, yearOf as dateYear } from "@markurtz/page-format/dates";
import { type ItemFile, itemFileOf, readFacts } from "../../catalog/items.ts";
import { itemOf } from "../../catalog/records.ts";
import { InputError } from "../../shared/job.ts";
import { defaultRule, ruleText } from "../../sync/select.ts";
import { contentDir } from "../../shared/site.ts";
import { gather, kindOf } from "../../meta/files.ts";
import { type Attached, isIn, type Local } from "./local.ts";
import {
  type Album,
  type AlbumFolder,
  type AlbumId,
  type AlbumRow,
  type FolderTree,
  type Subfolder,
  SECTION_OF,
  SECTIONS,
} from "./types.ts";

/** What the list is made from. */
export interface Cloud {
  /** Every record, by page path. */
  readonly records: readonly { readonly path: string; readonly record: MediaRecord }[];
  /** Every item the site has a file for, sent anything or not. */
  readonly items: readonly ItemFile[];
  /** Every client gallery in the bucket, by its short name. */
  readonly galleries: readonly string[];
  /** Reads a client gallery's gallery.json. */
  readonly gallery: (id: string) => Promise<Gallery | undefined>;
  /** How many pictures of each album needed Mark when its media was last read. */
  readonly attention?: ReadonlyMap<AlbumId, number>;
  /** What went wrong getting this far, such as the bucket's galleries not listing. */
  readonly problems?: readonly string[];
}

/** An item file's facts; undefined when it isn't there or can't be read, which the list reports. */
const factsIn = (file: string | undefined): Record<string, unknown> | undefined => {
  if (file === undefined || !existsSync(file)) return undefined;
  try {
    return readFacts(file);
  } catch {
    return undefined;
  }
};

/** An item's title, from its own file (the one given, else where it would be); its short name when it has none. */
export const titleOf = (path: string, own?: string): string => {
  const item = itemOf(path);
  const title = factsIn(own ?? itemFileOf(item))?.["title"];
  return typeof title === "string" && title.trim() ? title.trim() : item.slug;
};

/** An album's title for its jobs: a client gallery's name, else the item's title. */
export const albumTitleOf = (path: string): string => {
  const item = itemOf(path);
  return item.kind === "gallery" ? item.slug : titleOf(path);
};

/** Whether a record's file has a picture to show: a photo, a film's poster or a PDF's cover. */
const isPicture = (f: MediaRecord["files"][number]): boolean => f.kind !== "file";

/** The year a record is filed under: its newest file's. */
const yearOf = (record: MediaRecord): string | undefined =>
  record.files
    .map((f) => f.taken?.slice(0, 4))
    .filter((y): y is string => y !== undefined)
    .toSorted()
    .at(-1);

/** A record's row. */
const recordRow = (path: string, record: MediaRecord, local: Local, cloud: Cloud): AlbumRow => {
  // The page's first cover the record has; else the first file with a picture to show, as a
  // download has none.
  const covers = (factsIn(itemFileOf(itemOf(path)))?.["top"] as { covers?: unknown[] } | undefined)
    ?.covers;
  const cover =
    covers?.find((c) => record.files.some((f) => f.n === c && isPicture(f))) ??
    (shownFiles(record).find(isPicture) ?? record.files.find(isPicture))?.n;
  const year = yearOf(record);
  const attention = cloud.attention?.get(path);
  return {
    id: path,
    section: SECTION_OF[record.kind],
    kind: record.kind,
    title: titleOf(path),
    count: record.files.length,
    draft: record.draft === true,
    ...(year === undefined ? {} : { year }),
    ...(cover === undefined ? {} : { cover: { album: path, entry: String(cover) } }),
    ...(attention === undefined ? {} : { attention }),
    folders: local.albums[path]?.length ?? 0,
  };
};

/**
 * A client gallery's row; one whose gallery.json can't be read still lists, by its name, and
 * says why in the problems.
 */
const galleryRow = async (
  id: string,
  local: Local,
  cloud: Cloud,
  problems: string[],
): Promise<AlbumRow> => {
  const path = `studio/clients/${id}`;
  let gallery: Gallery | undefined;
  try {
    gallery = await cloud.gallery(id);
  } catch (error) {
    problems.push(`${path}: its gallery.json can't be read (${(error as Error).message})`);
  }
  const attention = cloud.attention?.get(path);
  return {
    id: path,
    section: "galleries",
    kind: "gallery",
    title: gallery?.title ?? id,
    count: gallery?.photos.length ?? 0,
    draft: false,
    ...(gallery?.date ? { year: gallery.date.slice(0, 4) } : {}),
    ...(gallery?.cover ? { cover: { album: path, entry: gallery.cover } } : {}),
    ...(attention === undefined ? {} : { attention }),
    folders: local.albums[path]?.length ?? 0,
  };
};

/** The badges of a project still being made, which the site lists first, as In the works. */
const IN_THE_WORKS = new Set(["In progress", "Coming soon"]);

/** The recipe courses and groups in the site's order (src/content/labels.yaml). */
interface RecipeLabels {
  readonly course: readonly string[];
  readonly group: readonly string[];
}

/** A list of words from a labels file's value; none when it isn't one. */
const wordsIn = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** A value's place in a list of labels; past the end when it isn't there. */
const rankIn = (list: readonly string[], value: unknown): number =>
  list.includes(String(value)) ? list.indexOf(String(value)) : list.length;

/** The recipe courses and groups in the site's order. */
const recipeLabelsOf = (): RecipeLabels => {
  const file = join(contentDir(), "labels.yaml");
  const labels: unknown = existsSync(file) ? parse(readFileSync(file, "utf8")) : undefined;
  const own = (labels as { recipes?: Record<string, unknown> } | undefined)?.recipes;
  return { course: wordsIn(own?.["course"]), group: wordsIn(own?.["group"]) };
};

/** A number from a fact, or the fallback when it has none. */
const numberOf = (value: unknown, fallback: number): number =>
  typeof value === "number" ? value : fallback;

/**
 * Where a row sits in its section as the site lists it by default, lowest first: albums newest
 * first by the day each began; projects, papers and talks newest year first, then by their files'
 * `order` (projects still being made first); recipes by course, then group, newest first in each;
 * posts newest first (one day's by file name, last first); client galleries newest first. A row
 * whose file can't be read goes last.
 */
const siteKey = (row: AlbumRow, file: string | undefined, labels: RecipeLabels): number[] => {
  const facts = factsIn(file);
  // A page document's date (a year, month or day) gives its year; a talk's or paper's file has one.
  const date = typeof facts?.["date"] === "string" || typeof facts?.["date"] === "number";
  const year = date
    ? dateYear(String(facts?.["date"]))
    : numberOf(facts?.["year"], Number(row.year ?? 0));
  if (!facts) return [Number.MAX_SAFE_INTEGER, -year];
  switch (row.kind) {
    case "album":
      return [-(Date.parse(firstDay(String(facts["date"]))) || 0)];
    case "recipe": {
      // In a course, those with no group first, then by group, as the Recipes page's rail.
      const group = facts["group"] === undefined ? -1 : rankIn(labels.group, facts["group"]);
      return [rankIn(labels.course, facts["course"]), group, -year];
    }
    case "post":
      return [-(Date.parse(String(facts["date"])) || 0)];
    default: {
      const works = row.kind === "project" && IN_THE_WORKS.has(String(facts["badge"]));
      return [works ? -Infinity : -year, numberOf(facts["order"], Number.MAX_SAFE_INTEGER)];
    }
  }
};

/** Within Research and talks, the papers (the site's Research page) before the talks (Speaking). */
const kindRank = (row: AlbumRow): number => (row.kind === "talk" ? 1 : 0);

/** Rows in the drop-down's order: by section, then as the site lists each by default. */
const ordered = (rows: readonly AlbumRow[], files: ReadonlyMap<string, string>): AlbumRow[] => {
  const labels = recipeLabelsOf();
  const keys = new Map(
    rows.map((r) => [
      r.id,
      r.kind === "gallery" ? [-Number(r.year ?? 0)] : siteKey(r, files.get(r.id), labels),
    ]),
  );
  const byKey = (a: AlbumRow, b: AlbumRow): number => {
    const x = keys.get(a.id) as number[];
    const y = keys.get(b.id) as number[];
    for (const [i, v] of x.entries()) if (v !== y[i]) return v - (y[i] as number);
    return 0;
  };
  return rows.toSorted(
    (a, b) =>
      SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) ||
      kindRank(a) - kindRank(b) ||
      byKey(a, b) ||
      (a.kind === "post" ? (files.get(b.id) ?? "").localeCompare(files.get(a.id) ?? "") : 0) ||
      a.title.localeCompare(b.title),
  );
};

/** An item with nothing sent yet: one the site has a file for, or one only attached to folders. */
const emptyRow = (path: string, local: Local, file?: string): AlbumRow => {
  const item = itemOf(path);
  return {
    id: path,
    section: SECTION_OF[item.kind],
    kind: item.kind,
    title: item.kind === "gallery" ? item.slug : titleOf(path, file),
    count: 0,
    // On the site already when it has a file there, unless that says draft; a new one is a draft.
    draft: item.kind !== "gallery" && (file === undefined || factsIn(file)?.["draft"] === true),
    empty: true,
    folders: local.albums[path]?.length ?? 0,
  };
};

/** The albums, and what went wrong reading them (the bucket's galleries, a gallery's file). */
export interface AlbumList {
  readonly albums: readonly AlbumRow[];
  readonly problems: readonly string[];
}

/**
 * Every album: items with records, every other item the site has a file for, and client
 * galleries. An album attached to folders but with no record or gallery yet lists too, so its
 * folders aren't lost.
 */
export const listAlbums = async (local: Local, cloud: Cloud): Promise<AlbumList> => {
  const problems = [...(cloud.problems ?? [])];
  const rows: AlbumRow[] = cloud.records.map(({ path, record }) =>
    recordRow(path, record, local, cloud),
  );
  const galleries = await Promise.all(
    cloud.galleries.map((g) => galleryRow(g, local, cloud, problems)),
  );
  const known = new Set([...rows, ...galleries].map((r) => r.id));
  const empty = cloud.items
    .filter(({ item }) => !known.has(item.path))
    .map(({ item, file }) => emptyRow(item.path, local, file));
  for (const r of empty) known.add(r.id);
  const waiting = Object.keys(local.albums)
    .filter((path) => !known.has(path))
    .map((path) => emptyRow(path, local));
  const files = new Map(cloud.items.map(({ item, file }) => [item.path, file]));
  for (const { item, file } of cloud.items.filter((f) => existsSync(f.file)))
    try {
      readFacts(file);
    } catch (error) {
      problems.push(`${item.path}: its site file can't be read (${(error as Error).message})`);
    }
  return { albums: ordered([...rows, ...galleries, ...empty, ...waiting], files), problems };
};

/** One album's row, read alone: its record, else its gallery, else its site file, else one waiting. */
const rowOf = async (local: Local, cloud: Cloud, id: AlbumId): Promise<AlbumRow | undefined> => {
  const record = cloud.records.find((r) => r.path === id);
  if (record) return recordRow(id, record.record, local, cloud);
  const slug = id.startsWith("studio/clients/") ? id.slice("studio/clients/".length) : undefined;
  if (slug !== undefined && cloud.galleries.includes(slug))
    return galleryRow(slug, local, cloud, []);
  const own = cloud.items.find(({ item }) => item.path === id);
  if (own) return emptyRow(id, local, own.file);
  return local.albums[id] ? emptyRow(id, local) : undefined;
};

/** An attached folder, and whether its drive is there now. */
const folderOf = (f: Attached): AlbumFolder => ({
  path: f.path,
  ...(f.select === undefined ? {} : { select: f.select }),
  skip: [...f.skip],
  subfolders: f.subfolders !== false,
  skipFolders: [...(f.skipFolders ?? [])],
  state: existsSync(f.path) ? "connected" : "offline",
});

/** Whether a file counts toward a folder's files: one sync can send or the app shows. */
const counted = (file: string): boolean => {
  const kind = kindOf(file);
  return kind !== "sidecar" && kind !== "other";
};

/**
 * The folders beneath an attached folder, with how many files each holds and, for one attached by
 * itself, the albums it goes to (the folders beneath it left out of the list).
 */
export const treeOf = (local: Local, path: string): FolderTree => {
  if (!existsSync(path)) return { path, files: 0, subfolders: [], offline: true };
  const files = gather([path]).filter(counted);
  const own = new Map<string, number>();
  let top = 0;
  for (const f of files) {
    const dir = relative(path, dirname(f)).split(sep).join("/");
    if (!dir) {
      top += 1;
      continue;
    }
    // Each folder on the way counts the file: a folder's count holds the folders beneath it.
    const parts = dir.split("/");
    for (let i = 1; i <= parts.length; i += 1) {
      const at = parts.slice(0, i).join("/");
      own.set(at, (own.get(at) ?? 0) + 1);
    }
  }
  // Folders with no file that counts are listed too, so the tree is the folder as Finder shows it.
  const walk = (dir: string, at: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }))
      if (entry.isDirectory() && !entry.name.startsWith(".")) {
        const sub = at ? `${at}/${entry.name}` : entry.name;
        if (!own.has(sub)) own.set(sub, 0);
        walk(join(dir, entry.name), sub);
      }
  };
  walk(path, "");
  const elsewhere = new Map<string, AlbumId[]>();
  for (const [album, folders] of Object.entries(local.albums))
    for (const f of folders)
      if (f.path !== path && isIn(f.path, path)) {
        const at = relative(path, f.path).split(sep).join("/");
        elsewhere.set(at, [...(elsewhere.get(at) ?? []), album]);
      }
  const subfolders: Subfolder[] = [];
  for (const at of [...own.keys()].toSorted((a, b) => a.localeCompare(b))) {
    // Beneath a folder attached by itself: that folder decides, so it isn't listed.
    if ([...elsewhere.keys()].some((e) => at !== e && at.startsWith(`${e}/`))) continue;
    const albums = elsewhere.get(at);
    subfolders.push({ path: at, files: own.get(at) ?? 0, ...(albums ? { attached: albums } : {}) });
  }
  return { path, files: top, subfolders };
};

/**
 * One album: its row, its folders with whether each is there, and its record's rule.
 *
 * @throws InputError for an id that is no album.
 */
export const showAlbum = async (local: Local, cloud: Cloud, id: AlbumId): Promise<Album> => {
  const row = await rowOf(local, cloud, id);
  if (!row) throw new InputError(`${id} is no album`);
  const own = local.albums[id] ?? [];
  const select = cloud.records.find((r) => r.path === id)?.record.select;
  return {
    ...row,
    attached: own.map(folderOf),
    ...(select === undefined ? {} : { select }),
    // A client gallery with no rule takes every photo; an item takes select.yaml's.
    ...(itemOf(id).kind === "gallery" ? {} : { siteRule: ruleText(defaultRule()) }),
  };
};
