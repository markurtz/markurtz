// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The albums the drop-down lists, cloud first: every item with a record, every item the site has
 * a file for (with no media sent yet), and every client gallery in the bucket; each with its
 * section, title, count, cover and the folders attached to it.
 *
 * @module
 */

import { existsSync } from "node:fs";
import type { Gallery } from "@markurtz/media-contract/gallery";
import { type MediaRecord, shownFiles } from "@markurtz/media-contract/records";
import { type ItemFile, itemFileOf, readFacts } from "../../catalog/items.ts";
import { itemOf } from "../../catalog/records.ts";
import { InputError } from "../../shared/job.ts";
import type { Local } from "./local.ts";
import {
  type Album,
  type AlbumFolder,
  type AlbumId,
  type AlbumRow,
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

/** An item's title, from its own file (the one given, else where it would be); its short name when it has none. */
export const titleOf = (path: string, own?: string): string => {
  const item = itemOf(path);
  const file = own ?? itemFileOf(item);
  const title = file && existsSync(file) ? readFacts(file)["title"] : undefined;
  return typeof title === "string" && title.trim() ? title.trim() : item.slug;
};

/** The year a record is filed under: its newest file's. */
const yearOf = (record: MediaRecord): string | undefined =>
  record.files
    .map((f) => f.taken?.slice(0, 4))
    .filter((y): y is string => y !== undefined)
    .toSorted()
    .at(-1);

/** A record's row. */
const recordRow = (path: string, record: MediaRecord, local: Local, cloud: Cloud): AlbumRow => {
  const cover = record.cover ?? shownFiles(record)[0]?.n ?? record.files[0]?.n;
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

/** Rows in the drop-down's order: by section, then newest year first, then by title. */
const ordered = (rows: readonly AlbumRow[]): AlbumRow[] =>
  rows.toSorted(
    (a, b) =>
      SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) ||
      (b.year ?? "").localeCompare(a.year ?? "") ||
      a.title.localeCompare(b.title),
  );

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
    draft:
      item.kind !== "gallery" &&
      (file === undefined || (existsSync(file) && readFacts(file)["draft"] === true)),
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
  return { albums: ordered([...rows, ...galleries, ...empty, ...waiting]), problems };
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
const folderOf = (f: {
  readonly path: string;
  readonly skip: readonly string[];
  readonly select?: string | undefined;
}): AlbumFolder => ({
  path: f.path,
  ...(f.select === undefined ? {} : { select: f.select }),
  skip: [...f.skip],
  state: existsSync(f.path) ? "connected" : "offline",
});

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
  };
};
