// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's page, as the panel lists and edits it: its folder's gallery.yaml, in the
 * short form every page document uses (`flow`, `top`, `covers` and `body` rows), shown as rows
 * the way a page of the site is.
 *
 * A gallery.yaml from before galleries took that form lays its page out the long way, and layout
 * edits made in the old media window may still wait for it in `pages.json` beside the local
 * settings. Reading either changes nothing: the panel shows the page as converting would leave it,
 * and only Convert writes. Convert first keeps both files as they were, beside them, then writes
 * the short form, reads it back and keeps it only if it lays out the very same page; otherwise it
 * puts the old file back. A gallery already sent is untouched in the bucket, so its clients see it
 * as they did until its next Send.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import {
  Document,
  isMap,
  isScalar,
  type Node,
  type Pair,
  Scalar,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";
import type { PageLayout } from "@markurtz/content/schema";
import { headingId } from "@markurtz/content/short";
import { openFacts, saveFacts } from "../../catalog/items.ts";
import { galleryOf } from "../../catalog/links.ts";
import { InputError } from "../../shared/job.ts";
import { writeWhole } from "../../shared/yaml.ts";
import { GALLERY_YAML, gallerySchema } from "../../sync/gallery.ts";
import { convertedOf, isLong, layoutOf, sameLayout, shortOf } from "../../sync/gallery-page.ts";
import { replay } from "../../app/page/edits.ts";
import { draftsFile, galleryFolder, keepDraft, readDrafts } from "../../app/page/drafts.ts";
import {
  editDocument,
  type Edit,
  type PageView,
  type Row,
  rowOf,
  StaleError,
  topRow,
  underOf,
} from "../document.ts";
import { GALLERY } from "./kind.ts";

/** The keys of gallery.yaml, in the order it writes them: its details, then its page. */
export const GALLERY_KEYS: ReadonlySet<string> = new Set([
  "title",
  "place",
  "date",
  "cover",
  "flow",
  "top",
  "covers",
  "body",
]);

/** The keys of its page, the only ones a layout edit may change. */
const PAGE_KEYS: ReadonlySet<string> = new Set(["flow", "top", "covers", "body", "rest"]);

/** The keys only the long form has, which converting takes out. */
const LONG_KEYS = ["intro", "sections", "blocks", "top", "flow"] as const;

/** A file's version: its text's hash, or `none` for no file. */
export const fileStamp = (file: string): string =>
  existsSync(file)
    ? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16)
    : "none";

/** Why a gallery's page must be converted before it is edited, and what converting does. */
export interface Converting {
  /** It lays its page out the long way. */
  readonly long: boolean;
  /** The titles of the layout edits that wait for it from the old media window. */
  readonly waiting: readonly string[];
  /** Waiting edits that no longer fit the page (their section gone), each with why. */
  readonly skipped: readonly string[];
  /** Where Convert keeps the files as they were. */
  readonly backups: readonly string[];
  /** Where Discard keeps the file the waiting edits are in, when some wait. */
  readonly discard?: string;
  /** Why it can't be converted, when it can't: nothing is written. */
  readonly problem?: string;
}

/** A gallery's page as the panel shows it. */
export interface GalleryLayout {
  readonly gallery: string;
  /** Its folder, where gallery.yaml is; none when no folder is attached. */
  readonly folder?: string;
  /** Whether that folder is here now (its drive plugged in). */
  readonly here: boolean;
  /** The version of gallery.yaml read, for the next write. */
  readonly stamp: string;
  /** Its page, as its rows: as converting would leave it, while it waits to be converted. */
  readonly page?: PageView;
  /** Set while it must be converted before it is edited. */
  readonly converting?: Converting;
  /** Copies Convert kept of the files as they were. */
  readonly kept?: readonly string[];
  /** Why gallery.yaml can't be read, if it can't: nothing is shown or written. */
  readonly problems?: readonly string[];
  /** What its sections' rules ask of the photos, for the panel to check against them. */
  readonly needs?: readonly Need[];
}

/** A tag, a place or a camera a section's rule asks for: Send stops while no photo has it. */
export interface Need {
  /** The section, by its title, or its id when it has none. */
  readonly section: string;
  readonly group: "who" | "what" | "scene" | "places" | "camera";
  readonly value: string;
}

/** What each section's rule asks of the photos. */
export const needsOf = (layout: PageLayout): Need[] =>
  layout.sections.flatMap((s) =>
    (["who", "what", "scene", "places", "camera"] as const).flatMap((group) =>
      (s.rule?.[group] ?? []).map((value) => ({ section: s.title ?? s.id, group, value })),
    ),
  );

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A file's nth kept copy: `.old` goes before its own extension, whatever its folders are named. */
const oldName = (file: string, n: number): string => {
  const ext = extname(file);
  return `${file.slice(0, file.length - ext.length)}.old${n === 1 ? "" : `-${n}`}${ext}`;
};

/** Where a file's copy as it was goes: beside it, `.old` before its extension, never over one. */
export const keptName = (file: string): string => {
  for (let n = 1; ; n += 1) {
    const name = oldName(file, n);
    if (!existsSync(name)) return name;
  }
};

/** The copies Convert kept beside a file, first first. */
const keptOf = (file: string): string[] => {
  const found: string[] = [];
  for (let n = 1; ; n += 1) {
    const name = oldName(file, n);
    if (!existsSync(name)) return found;
    found.push(name);
  }
};

/** gallery.yaml as a document to change: an empty file's, or none, is an empty map. */
const docOf = (file: string, was: string | undefined): Document => {
  const doc = was === undefined ? new Document({}) : openFacts(file);
  if (!isMap(doc.contents)) doc.contents = doc.createNode({});
  return doc;
};

/** A page view of a gallery's short keys, for the panel's rows. */
const viewOf = (
  path: string,
  file: string,
  stamp: string,
  raw: Readonly<Record<string, unknown>>,
  short: Readonly<Record<string, unknown>>,
): PageView => {
  const body = Array.isArray(short["body"]) ? short["body"] : [];
  const title = typeof raw["title"] === "string" ? raw["title"] : basename(dirname(file));
  return {
    address: path,
    folder: dirname(file),
    file,
    stamp,
    title,
    summary: "",
    // Every row was read, so each starts with a word the panel lists.
    rows: [topRow(short, "behind"), ...underOf(body.map((r, n) => rowOf(r, n) as Row))],
    kind: GALLERY,
    doc: { ...short },
  };
};

/** The short keys a gallery.yaml holds as written. */
const shortIn = (raw: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries([...PAGE_KEYS].flatMap((k) => (raw[k] === undefined ? [] : [[k, raw[k]]])));

/** What a gallery's folder holds of its page, read, and the layout as converting would leave it. */
interface Read {
  readonly base: Omit<GalleryLayout, "page" | "converting" | "kept" | "problems">;
  readonly album: string;
  readonly file?: string;
  readonly raw?: Readonly<Record<string, unknown>>;
  /** The page it lays out, with any waiting edits made on it. */
  readonly layout?: PageLayout;
  readonly problems?: readonly string[];
  readonly converting?: Converting;
}

/** Reads a gallery's page from its folder, changing nothing. */
const readIn = (localFile: string, path: string): Read => {
  const { path: album, id } = galleryOf(path);
  const folder = galleryFolder(localFile, album);
  if (folder === undefined) return { base: { gallery: id, here: false, stamp: "none" }, album };
  const here = existsSync(folder);
  const file = join(folder, GALLERY_YAML);
  const base = { gallery: id, folder, here, stamp: fileStamp(file) };
  if (!here) return { base, album };
  let raw: Record<string, unknown> = {};
  try {
    const value: unknown = existsSync(file) ? openFacts(file).toJS() : {};
    if (value !== null && value !== undefined && !isRecord(value))
      return { base, album, file, problems: [`${GALLERY_YAML} isn't a map of keys`] };
    raw = value ?? {};
  } catch (error) {
    return { base, album, file, problems: [(error as Error).message] };
  }
  const read = layoutOf(raw);
  if (read.problems) return { base, album, file, raw, problems: read.problems };
  let draft;
  try {
    draft = readDrafts(localFile)[album];
  } catch (error) {
    return { base, album, file, raw, problems: [(error as Error).message] };
  }
  const long = isLong(raw);
  if (!long && !draft) return { base, album, file, raw, layout: read.layout };
  const replayed = draft ? replay(read.layout, draft.edits) : { layout: read.layout, skipped: [] };
  const converted = convertedOf(replayed.layout);
  const drafts = draft ? keptName(draftsFile(localFile)) : undefined;
  const backups = [...(existsSync(file) ? [keptName(file)] : []), ...(drafts ? [drafts] : [])];
  return {
    base,
    album,
    file,
    raw,
    layout: replayed.layout,
    converting: {
      long,
      waiting: draft?.edits.map((e) => e.title) ?? [],
      skipped: replayed.skipped.map((s) => `${s.edit.title}: ${s.why}`),
      backups,
      ...(drafts ? { discard: drafts } : {}),
      ...(converted.problem === undefined ? {} : { problem: converted.problem }),
    },
  };
};

/** A gallery's page, from its folder's gallery.yaml: reading it never writes. */
export const readLayout = (localFile: string, path: string): GalleryLayout => {
  const read = readIn(localFile, path);
  const kept =
    read.file === undefined ? [] : [...keptOf(read.file), ...keptOf(draftsFile(localFile))];
  const out = { ...read.base, ...(kept.length ? { kept } : {}) };
  if (read.problems) return { ...out, problems: read.problems };
  if (read.file === undefined || read.raw === undefined || read.layout === undefined) return out;
  const short = read.converting ? shortOf(read.layout) : shortIn(read.raw);
  return {
    ...out,
    page: viewOf(path, read.file, read.base.stamp, read.raw, short),
    needs: needsOf(read.layout),
    ...(read.converting ? { converting: read.converting } : {}),
  };
};

/** A read that may be written to: its folder is here and it changed nothing since `stamp`. */
const writable = (read: Read, stamp: string): string => {
  if (read.base.folder === undefined)
    throw new InputError("attach its folder first (Add pictures): its page lives there");
  if (!read.base.here) throw new InputError(`${read.base.folder} isn't plugged in`);
  if (read.base.stamp !== stamp) throw new StaleError(`${GALLERY_YAML} changed since it was read`);
  if (read.problems) throw new InputError(read.problems.join("; "));
  return read.file as string;
};

/**
 * A comment of the long form: above or beside a section or block (`key` unset), one of its keys or
 * its rule's (`key`), or a page key of its own (`id` unset).
 */
interface Note {
  readonly id?: string;
  readonly key?: string;
  readonly where: "before" | "after";
  readonly text: string;
}

/** A pair's key as text: a key made in code may be a plain value rather than a node. */
const keyOf = (pair: Pair): string => String(isScalar(pair.key) ? pair.key.value : pair.key);

/** A pair's key as a node, made one if it is a plain value, so a comment can sit on it. */
const keyNode = (pair: Pair): Scalar => {
  if (!isScalar(pair.key)) pair.key = new Scalar(pair.key);
  return pair.key as Scalar;
};

/** A key of a long section or block, as its row of the short form names it. */
const ROW_KEY: Readonly<Record<string, string>> = { title: "section" };

/** The comments a node's pair carries: above its key, and after its value. */
const pairNotes = (pair: Pair, at: Omit<Note, "where" | "text">): Note[] => {
  const key = pair.key as Scalar;
  const value = pair.value as Node | null;
  return [
    ...(key.commentBefore ? [{ ...at, where: "before" as const, text: key.commentBefore }] : []),
    ...(value?.comment ? [{ ...at, where: "after" as const, text: value.comment }] : []),
  ];
};

/** Every comment of the long form's page keys, sections and blocks. */
const notesOf = (doc: Document): Note[] => {
  const notes: Note[] = [];
  const top = doc.contents as YAMLMap;
  for (const pair of top.items) {
    const name = keyOf(pair);
    if (!(LONG_KEYS as readonly string[]).includes(name)) continue;
    notes.push(...pairNotes(pair, { key: name }));
    if (name !== "sections" && name !== "blocks") continue;
    // The page read, so each is a list of maps with an id.
    const list = pair.value as YAMLSeq<YAMLMap>;
    for (const [n, item] of list.items.entries()) {
      const id = String(item.get("id"));
      // A comment above the first item is the list's own.
      const above = n === 0 ? (item.commentBefore ?? list.commentBefore) : item.commentBefore;
      if (above) notes.push({ id, where: "before", text: above });
      if (item.comment) notes.push({ id, where: "after", text: item.comment });
      for (const inner of item.items) {
        const key = keyOf(inner);
        // A map's keys (a rule's, a place's) are the row's own in the short form: its comments go
        // to its first key there.
        const first = isMap(inner.value) ? inner.value.items[0] : undefined;
        notes.push(...pairNotes(inner, { id, key: ROW_KEY[key] ?? (first ? keyOf(first) : key) }));
        if (isMap(inner.value))
          for (const owned of inner.value.items)
            notes.push(...pairNotes(owned, { id, key: keyOf(owned) }));
      }
    }
  }
  return notes;
};

/** Puts a comment on a pair: above its key, or after its value. */
const putOn = (pair: Pair, note: Note): void => {
  if (note.where === "before") keyNode(pair).commentBefore = note.text;
  else (pair.value as Node).comment = note.text;
};

/**
 * Puts each comment back where its words went in the short form: on the row with the same id, on
 * the key it was on; one with no such place goes above `body`, so none is lost.
 */
const carryNotes = (doc: Document, notes: readonly Note[]): void => {
  const top = doc.contents as YAMLMap;
  // Each row of the body is a map.
  const body = doc.get("body", true) as YAMLSeq<YAMLMap> | undefined;
  const rows = new Map<string, YAMLMap>();
  for (const item of body?.items ?? []) {
    // A row writes its id only where it isn't the one its place gives: a section's is its title's.
    const own = item.get("id");
    const title = item.get("section");
    rows.set(typeof own === "string" ? own : headingId(String(title)), item);
  }
  const left: string[] = [];
  for (const note of notes) {
    const row = note.id === undefined ? undefined : rows.get(note.id);
    const map = note.id === undefined ? top : row;
    if (map && note.key === undefined) {
      if (note.where === "before") map.commentBefore = note.text;
      else map.comment = note.text;
      continue;
    }
    const pair = map?.items.find((p) => keyOf(p) === note.key);
    // Above a row's first key is above the row.
    if (row && pair === row.items[0] && note.where === "before") {
      row.commentBefore = [row.commentBefore, note.text].filter(Boolean).join("\n");
      continue;
    }
    if (pair && pair.value !== null) putOn(pair, note);
    else left.push(note.text);
  }
  if (!left.length) return;
  const at = top.items.find((p) => keyOf(p) === "body") ?? top.items.at(-1);
  if (at) {
    const key = keyNode(at);
    key.commentBefore = [key.commentBefore, ...left].filter(Boolean).join("\n");
  } else doc.commentBefore = [doc.commentBefore, ...left].filter(Boolean).join("\n");
};

/**
 * Converts a gallery's page to the short form, with the layout edits waiting for it made: keeps
 * gallery.yaml and pages.json as they were beside them first, and keeps the new file only when
 * it reads back as the very same page. Its details and their comments stay as they were, and
 * a section's or block's comments go to its row.
 *
 * @throws InputError for a gallery with nothing to convert, or one that can't be; StaleError
 *   when gallery.yaml changed since `stamp`.
 */
export const convertLayout = (localFile: string, path: string, stamp: string): GalleryLayout => {
  const read = readIn(localFile, path);
  const file = writable(read, stamp);
  const converting = read.converting;
  if (!converting) throw new InputError("its page is in the short form already");
  if (converting.problem !== undefined)
    throw new InputError(`it can't be converted: ${converting.problem}`);
  const layout = read.layout as PageLayout;
  const short = shortOf(layout);
  const was = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (was !== undefined) copyFileSync(file, keptName(file));
  if (converting.waiting.length) {
    const drafts = draftsFile(localFile);
    copyFileSync(drafts, keptName(drafts));
  }
  const doc = docOf(file, was);
  const notes = notesOf(doc);
  for (const key of LONG_KEYS) doc.delete(key);
  editDocument(
    doc,
    Object.entries(short).map(([key, value]) => ({ path: [key], value })),
    GALLERY_KEYS,
    "a gallery",
  );
  carryNotes(doc, notes);
  saveFacts(file, doc, was);
  // Kept only if it lays out the very same page; else the file goes back as it was.
  const back = layoutOf(openFacts(file).toJS() as Record<string, unknown>);
  /* v8 ignore start -- convertedOf read the very same keys back already: a guard on the writer */
  if (back.problems || !sameLayout(back.layout, layout)) {
    if (was !== undefined) writeWhole(file, was);
    throw new InputError(
      `it can't be converted: the file written lays out ${back.problems ? `no page (${back.problems.join("; ")})` : "a different page"}, so ${GALLERY_YAML} is as it was`,
    );
  }
  /* v8 ignore stop */
  if (converting.waiting.length) keepDraft(localFile, read.album, null);
  return readLayout(localFile, path);
};

/**
 * Writes changes into a gallery's page, at once, over the version the panel read; only its page's
 * keys may change, and the page they make must read.
 *
 * @throws InputError for a gallery that must be converted first, or a page that wouldn't read;
 *   StaleError when gallery.yaml changed since `stamp`.
 */
export const writeLayout = (
  localFile: string,
  path: string,
  stamp: string,
  edits: readonly Edit[],
): GalleryLayout => {
  const read = readIn(localFile, path);
  const file = writable(read, stamp);
  if (read.converting)
    throw new InputError("convert its page first: it lays its page out the old way");
  const was = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const doc = docOf(file, was);
  editDocument(doc, edits, PAGE_KEYS, "a gallery's page");
  const raw = doc.toJS() as Record<string, unknown>;
  const checked = gallerySchema.safeParse(raw);
  if (!checked.success)
    throw new InputError(
      checked.error.issues
        .map((i) => `${i.path.join(".") || GALLERY_YAML}: ${i.message}`)
        .join("; "),
    );
  const page = layoutOf(raw);
  if (page.problems) throw new InputError(page.problems.join("; "));
  saveFacts(file, doc, was);
  return readLayout(localFile, path);
};

/**
 * Discards the layout edits waiting for a gallery from the old media window, keeping a copy of
 * the file they wait in beside it first.
 *
 * @throws InputError when none wait.
 */
export const discardWaiting = (localFile: string, path: string): GalleryLayout => {
  const { path: album } = galleryOf(path);
  if (!readDrafts(localFile)[album]) throw new InputError("no edits wait for this gallery");
  const drafts = draftsFile(localFile);
  copyFileSync(drafts, keptName(drafts));
  keepDraft(localFile, album, null);
  return readLayout(localFile, path);
};
