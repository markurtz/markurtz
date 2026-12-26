// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page the site shows, as the panel lists it, and the edits the panel writes into its
 * `page.yaml` at once. A page is listed as its rows: Details (its title and summary), each row of its
 * body in order, and Pictures when it has a media record. Each write checks the file is still the
 * one the panel read (by its stamp), changes only the keys it names and keeps every other line as
 * it was written; the dev server sees the file change and redraws the page.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isMap, isScalar, isSeq, type Document, parseDocument, type YAMLMap } from "yaml";
import { keepLines } from "../catalog/items.ts";
import { InputError } from "../shared/job.ts";
import { formatYaml, writeWhole } from "../shared/yaml.ts";
import { readTicked } from "../sync/ticked.ts";
import { addressOf, folderOf, kindAt } from "@markurtz/content/kinds";
import { type Look, MAP_LOOKS } from "@markurtz/content/schema";
import { readSite, type Site, SITE_NAME } from "@markurtz/content/site";
import { fileKey, ITEMS, parseItemPath, pathOfFolder } from "@markurtz/media-contract/records";
import { checksOf, type Failed } from "./checks.ts";
import { clearGuess, type ToFill, toFillIn } from "./fill.ts";
import { checkFacts, type Short, specsOf } from "./panel/fields/spec.ts";

/** The words a row of a page's body starts with, in the order the format lists them. */
export const WORDS = [
  "section",
  "text",
  "note",
  "media",
  "place",
  "cards",
  "gear",
  "cook",
] as const;

/** What a row of a page's body is. */
export type Word = (typeof WORDS)[number];

/** One thing the panel lists for a page. */
export interface Row {
  /**
   * Stable for the page: `details`, `top` (its layout and covers, on a page with pictures),
   * `pictures`, `galleries` (the Clients page's client galleries),
   * or `body.<n>` for the nth row of the body.
   */
  readonly id: string;
  readonly kind: "details" | "top" | "facts" | "pictures" | "galleries" | Word;
  /** What the row says, in a line: a title, a text's first line, a list's kind. */
  readonly text: string;
  /** How many: a page's ticked pictures (the site's, until any are ticked), or a media row's or a cards row's entries. */
  readonly count?: number | undefined;
  /** A place row drawn as a map. */
  readonly map?: true;
  /** The id of the element on the site the row is drawn as, to outline and scroll to. */
  readonly anchor?: string;
  /** The row of the section it sits under (`body.<n>`), for a row of the body after a section. */
  readonly under?: string;
  /** For Pictures: the page's covers, by file number, first first. */
  readonly covers?: readonly number[];
}

/** The page an address shows, as the panel lists it. */
export interface PageView {
  readonly address: string;
  /** Its folder under the content folder: `""` for Home. */
  readonly folder: string;
  /** Its document, under the content folder. */
  readonly file: string;
  /** The document as read, to write over only that version. */
  readonly stamp: string;
  readonly title: string;
  readonly summary: string;
  readonly rows: readonly Row[];
  /** Its kind, by name, such as `talk`; none for a folder no kind holds. */
  readonly kind?: string | undefined;
  /** The document as page.yaml holds it, for the forms that edit its facts. */
  readonly doc: Readonly<Record<string, unknown>>;
  /** The checks that fail on the page, each on the row it marks; none when every one passes. */
  readonly failed?: readonly Failed[];
  /** The numbers of its own files the site shows, which a fact may name; none with no media.yaml. */
  readonly files?: readonly number[];
  /** Facts a new draft was made without, still to fill in or guessed; none once all are. */
  readonly toFill?: readonly ToFill[];
}

export type { Failed } from "./checks.ts";

/** An address with no page document: nothing to edit there. */
export interface NoPage {
  readonly address: string;
  readonly file: undefined;
}

/**
 * One change to a page's document, by a key's path in it:
 * - `value`: the key's new value; undefined takes it out (and `count` items of a list from there).
 * - `insert`: new items put into the list before the item the path names (its length: at the end).
 * - `moveTo`: moves `count` items of a list, from the item the path names, so the first is at this
 *   index once they are moved. Moved and kept items keep their comments.
 */
export interface Edit {
  readonly path: readonly (string | number)[];
  readonly value?: unknown;
  readonly insert?: readonly unknown[] | undefined;
  readonly moveTo?: number | undefined;
  /** How many items of a list a move or a removal takes: 1 when left out. */
  readonly count?: number | undefined;
}

/** A write refused because the file changed since it was read. */
export class StaleError extends InputError {}

/** A text's stamp: its hash, cut short. */
export const stampOf = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

/** A section title's jump link, as the site makes it. */
export const anchorOf = (title: string): string =>
  title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** The first line of some Markdown, cut to a line's length. */
const lineOf = (text: string): string => {
  const first = text.split("\n").find((l) => l.trim()) ?? "";
  const plain = first.replace(/^#+\s*/, "").trim();
  return plain.length > 80 ? `${plain.slice(0, 79).trimEnd()}…` : plain;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A body row as the panel lists it; undefined for one that starts with no known word. */
export const rowOf = (row: unknown, n: number): Row | undefined => {
  if (!isRecord(row)) return undefined;
  const kind = WORDS.find((w) => w === Object.keys(row)[0]);
  if (!kind) return undefined;
  const value = row[kind];
  const id = `body.${n}`;
  const own = typeof row["id"] === "string" ? row["id"] : undefined;
  switch (kind) {
    case "section": {
      const title = String(value ?? "");
      return { id, kind, text: title, anchor: own ?? anchorOf(title) };
    }
    case "media":
    case "cards":
      return Array.isArray(value)
        ? { id, kind, text: "", count: value.length, ...(own ? { anchor: own } : {}) }
        : { id, kind, text: String(value ?? ""), ...(own ? { anchor: own } : {}) };
    default:
      return {
        id,
        kind,
        text: typeof value === "string" ? lineOf(value) : "",
        ...(own ? { anchor: own } : {}),
        ...(kind === "place" && MAP_LOOKS.has(row["look"] as Look) ? { map: true } : {}),
      };
  }
};

/** The body's rows, each after a section marked as under it and shown as it on the site. */
export const underOf = (rows: readonly Row[]): Row[] => {
  let section: Row | undefined;
  return rows.map((row) => {
    if (row.kind === "section") {
      section = row;
      return row;
    }
    if (!section) return row;
    // A row with no element of its own is shown as the section it sits in.
    const anchor = row.anchor ?? section.anchor;
    return { ...row, under: section.id, ...(anchor !== undefined && { anchor }) };
  });
};

/** A media record's files as parsed, while its file is unchanged: a big album's is slow to parse. */
const recordFiles = new Map<string, { size: number; mtime: number; files: unknown[] }>();

/** A page folder's media.yaml's files, parsed once while the file is unchanged; none without one. */
const filesOfRecord = (folder: string): unknown[] | undefined => {
  const file = join(folder, "media.yaml");
  const at = statSync(file, { throwIfNoEntry: false });
  if (!at) return undefined;
  const hit = recordFiles.get(file);
  if (hit && hit.size === at.size && hit.mtime === at.mtimeMs) return hit.files;
  const got: unknown = parseDocument(readFileSync(file, "utf8")).toJS()?.files;
  const files = Array.isArray(got) ? got : [];
  recordFiles.set(file, { size: at.size, mtime: at.mtimeMs, files });
  return files;
};

/** How many files a page's media record lists; undefined for a page with none. */
export const picturesIn = (folder: string): number | undefined => filesOfRecord(folder)?.length;

/**
 * The numbers of the files a page folder's media.yaml shows on the site: those not drafts. None
 * when it has no media.yaml.
 */
export const shownFilesIn = (folder: string, kind?: string): number[] | undefined =>
  filesOfRecord(folder)
    ?.filter((f): f is Record<string, unknown> => isRecord(f) && f["draft"] !== true)
    .filter((f) => kind === undefined || f["kind"] === kind)
    .map((f) => f["n"])
    .filter((n): n is number => Number.isInteger(n));

/**
 * Every picture the site shows, by its key (`home/01`, `studio/albums/antarctica/03`): what a page
 * may name as a picture of the site's.
 */
export const pictureKeysIn = (content: string): string[] =>
  pageFolders(content).flatMap((folder) =>
    (shownFilesIn(join(content, folder), "image") ?? []).map((n) =>
      fileKey(pathOfFolder(folder), n),
    ),
  );

/** A document that parses, or an error naming the file and its first fault. */
export const parsed = (text: string, file: string): Document => {
  const doc = parseDocument(text);
  const [error] = doc.errors;
  if (error) throw new InputError(`${file}: ${error.message.split("\n")[0]?.replace(/:$/, "")}`);
  return doc;
};

/** The keys a page document holds at its top: an edit may change only these. */
export const PAGE_KEYS = new Set([
  "title",
  "summary",
  "date",
  "until",
  "tags",
  "draft",
  "pin",
  "priority",
  "top",
  "covers",
  "facts",
  "body",
  "rest",
]);

/**
 * A value as the document writes it: a list of words or numbers keeps the style its old list had,
 * and a new one is written on one line, as the format's examples are (`tags: [photo, travel]`); a
 * list that holds a record is written a line an item, whatever the old list was.
 */
export const nodeFor = (
  doc: Document,
  at: readonly (string | number)[],
  value: unknown,
): unknown => {
  if (!Array.isArray(value)) return value;
  const node = doc.createNode(value);
  const old = doc.getIn(at, true);
  // On one line only while every item is plain: a record among them is written on its own lines.
  if (isSeq(node))
    node.flow =
      value.every((v) => typeof v !== "object") && (isSeq(old) ? Boolean(old.flow) : true);
  return node;
};

/**
 * Inserts, moves or takes out items of a list in place, so every item kept keeps its own node and
 * the comments on it.
 *
 * @throws InputError when the path names no item of a list, or the move or count runs off its end.
 */
const listEdit = (doc: Document, edit: Edit): void => {
  const at = edit.path.slice(0, -1);
  const n = edit.path.at(-1);
  const name = edit.path.join(".");
  if (typeof n !== "number") throw new InputError(`${name} names no item of a list`);
  if (edit.insert !== undefined) {
    if (!doc.hasIn(at)) doc.setIn(at, doc.createNode([]));
    const list = doc.getIn(at, true);
    if (!isSeq(list)) throw new InputError(`${at.join(".")} isn't a list`);
    if (n > list.items.length) throw new InputError(`${name} is past the end of its list`);
    list.items.splice(n, 0, ...edit.insert.map((v) => doc.createNode(v)));
    return;
  }
  const list = doc.getIn(at, true);
  if (!isSeq(list)) throw new InputError(`${at.join(".")} isn't a list`);
  const count = edit.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || n + count > list.items.length)
    throw new InputError(`${name} has no ${count === 1 ? "item" : `${count} items`} to change`);
  const taken = list.items.splice(n, count);
  if (edit.moveTo === undefined) return;
  if (!Number.isInteger(edit.moveTo) || edit.moveTo < 0 || edit.moveTo > list.items.length)
    throw new InputError(`${name} can't move to ${edit.moveTo}`);
  list.items.splice(edit.moveTo, 0, ...taken);
};

/** A map key's name. */
const keyOf = (key: unknown): unknown => (isScalar(key) ? key.value : key);

/** Moves a top-level key, if the page has it, before the first key the format writes after it. */
const placeKey = (map: YAMLMap, key: string, keys: ReadonlySet<string>): void => {
  const order = [...keys];
  const rank = order.indexOf(key);
  const from = map.items.findIndex((p) => keyOf(p.key) === key);
  if (from < 0) return;
  const [pair] = map.items.splice(from, 1);
  const to = map.items.findIndex((p) => order.indexOf(String(keyOf(p.key))) > rank);
  map.items.splice(to < 0 ? map.items.length : to, 0, pair as (typeof map.items)[number]);
};

/** The settings of a content folder, as written: for Settings and the forms' label lists. */
export const siteFileIn = (content: string): { raw: unknown; stamp: string } => {
  const file = join(content, SITE_NAME);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "labels: {}\n";
  return { raw: parsed(text, SITE_NAME).toJS(), stamp: stampOf(text) };
};

/** The settings last read, by their file's words: every page's check reads them. */
let siteRead: { readonly file: string; readonly text: string; readonly site: Site } | undefined;

/** The settings of a content folder, read; read again only once their file's words change. */
export const siteIn = (content: string): Site => {
  const file = join(content, SITE_NAME);
  const text = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (siteRead && siteRead.file === file && siteRead.text === text) return siteRead.site;
  const site = readSite(siteFileIn(content).raw);
  if (text !== undefined) siteRead = { file, text, site };
  return site;
};

/** The name of every page's document. */
const PAGE_FILE = "page.yaml";

/** A page document's path under the content folder. */
export const pageFileOf = (folder: string): string =>
  folder ? `${folder}/${PAGE_FILE}` : PAGE_FILE;

/**
 * An address's path, without its query, hash, host or the slashes at either end: `""` for Home.
 * A path that climbs out (`..`) or names a hidden part gives undefined.
 */
export const pathOf = (address: string): string | undefined => {
  let path: string;
  try {
    path = decodeURIComponent(new URL(address, "http://site.invalid").pathname);
  } catch {
    return undefined;
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.some((p) => p.startsWith(".") || p.includes("\\"))) return undefined;
  return parts.join("/");
};

/** The address the site shows a folder's page at, with the slash the site's addresses end in. */
export const shownAt = (folder: string): string => {
  const address = addressOf(folder);
  return address === "/" ? address : `${address}/`;
};

/**
 * Every page folder of the content folder (`""` for Home), by walking it: a folder with a
 * page.yaml; templates (`_example`) and hidden folders, and anything inside them, are left out.
 */
export const pageFolders = (content: string): string[] => {
  const found: string[] = [];
  const walk = (folder: string): void => {
    if (existsSync(join(content, pageFileOf(folder)))) found.push(folder);
    for (const entry of readdirSync(join(content, folder), { withFileTypes: true }))
      if (entry.isDirectory() && !entry.name.startsWith(".") && !entry.name.startsWith("_"))
        walk(folder ? `${folder}/${entry.name}` : entry.name);
  };
  if (existsSync(content)) walk("");
  return found;
};

/** The folder of the page an address shows, in this content folder, if it is one of its pages. */
const pageFolder = (content: string, address: string): string | undefined => {
  const path = pathOf(address);
  return path === undefined ? undefined : folderOf(path, pageFolders(content));
};

/**
 * A page's Layout and cover row: its layout as written, else its kind's, and its covers by number.
 */
export const topRow = (doc: Readonly<Record<string, unknown>>, fallback = ""): Row => ({
  id: "top",
  kind: "top",
  text: typeof doc["top"] === "string" ? doc["top"] : fallback,
  covers: Array.isArray(doc["covers"])
    ? doc["covers"].filter((n): n is number => Number.isInteger(n))
    : [],
});

/** The Clients page's folder, which lists the client galleries. */
export const CLIENTS = ITEMS.gallery.folder;

const rowsIn = (content: string, folder: string, doc: Record<string, unknown>): Row[] => {
  const title = typeof doc["title"] === "string" ? doc["title"] : "";
  const body = Array.isArray(doc["body"]) ? doc["body"] : [];
  const kind = kindAt(folder, isRecord(doc["facts"]) ? doc["facts"] : {});
  const facts = kind !== undefined && specsOf(kind, siteIn(content)).length > 0;
  // A recipe's or a guide's Cooklang file shows first unless a cook row places it.
  const cook =
    kind?.cook !== undefined &&
    !body.some((r) => isRecord(r) && "cook" in r) &&
    existsSync(join(content, folder, `${kind.cook}.cook`))
      ? [{ id: "cook", kind: "cook", text: kind.cook } as const]
      : [];
  // A page whose kind takes pictures has Pictures before its first: Add pictures starts there.
  const item = parseItemPath(pathOfFolder(folder))?.kind;
  const sent =
    picturesIn(join(content, folder)) ??
    (item && item !== "gallery" && ITEMS[item].takes.includes("image") ? 0 : undefined);
  // Its count is the pictures ticked to go on the page, once any were ticked or unticked here;
  // until then, those the site has. The list is only looked at: none is started by this read.
  const list = item && sent !== undefined ? readTicked(pathOfFolder(folder), () => []) : undefined;
  const pictures = list?.stamp ? list.ticked.length : sent;
  const covers = Array.isArray(doc["covers"])
    ? doc["covers"].filter((n): n is number => Number.isInteger(n))
    : [];
  return [
    { id: "details", kind: "details", text: title },
    // A page with pictures opens with its layout and covers, Top's Layout and cover, unless it
    // opens with the site's drawn art.
    ...(pictures === undefined || kind?.top === "art" ? [] : [topRow(doc, kind?.top)]),
    ...(facts ? [{ id: "facts", kind: "facts", text: "" } as const] : []),
    // The Clients page holds every client gallery: they live outside the repo, beside it.
    ...(folder === CLIENTS ? [{ id: "galleries", kind: "galleries", text: "" } as const] : []),
    ...cook,
    ...underOf(body.flatMap((r, n) => rowOf(r, n) ?? [])),
    ...(pictures === undefined
      ? []
      : [{ id: "pictures", kind: "pictures", text: "", count: pictures, covers } as const]),
  ];
};

/** A page's checks, each on a row the panel lists: one about another goes on Details. */
const checksOn = (
  content: string,
  folder: string,
  rows: readonly Row[],
  folders: readonly string[] = pageFolders(content),
): Failed[] => {
  const listed = new Set(rows.map((r) => r.id));
  return checksOf(content, folder, folders).map((f): Failed =>
    listed.has(f.row) ? f : Object.assign({}, f, { row: "details" }),
  );
};

/**
 * A page's checks, as its panel shows them: each on a row it lists. A page whose file doesn't read
 * has only Details.
 */
export const pageChecks = (
  content: string,
  folder: string,
  folders: readonly string[] = pageFolders(content),
): Failed[] => {
  let doc: Record<string, unknown> = {};
  try {
    const data: unknown = parseDocument(
      readFileSync(join(content, pageFileOf(folder)), "utf8"),
    ).toJS();
    if (isRecord(data)) doc = data;
  } catch {
    // Its YAML check says why.
  }
  return checksOn(content, folder, rowsIn(content, folder, doc), folders);
};

/** The page an address shows, read from the content folder. */
export const readPage = (content: string, address: string): PageView | NoPage => {
  const folder = pageFolder(content, address);
  const file = folder === undefined ? undefined : pageFileOf(folder);
  if (folder === undefined || file === undefined || !existsSync(join(content, file)))
    return { address, file: undefined };
  const text = readFileSync(join(content, file), "utf8");
  const read = parsed(text, file);
  const data: unknown = read.toJS();
  const doc = isRecord(data) ? data : {};
  const toFill = toFillIn(read);
  const title = typeof doc["title"] === "string" ? doc["title"] : "";
  const kind = kindAt(folder, isRecord(doc["facts"]) ? doc["facts"] : {});
  const rows = rowsIn(content, folder, doc);
  const failed = checksOn(content, folder, rows);
  const files = shownFilesIn(join(content, folder));
  return {
    address,
    folder,
    file,
    stamp: stampOf(text),
    title,
    summary: typeof doc["summary"] === "string" ? doc["summary"] : "",
    rows,
    ...(kind && { kind: kind.name }),
    doc,
    ...(failed.length ? { failed } : {}),
    ...(files === undefined ? {} : { files }),
    ...(toFill.length ? { toFill } : {}),
  };
};

/**
 * Makes changes in a document, in place, each on a key of `keys` only; a key it didn't have goes
 * where `keys` orders it, not at the end.
 *
 * @throws InputError for a change on any other key, or a title taken away.
 */
export const editDocument = (
  doc: Document,
  edits: readonly Edit[],
  keys: ReadonlySet<string>,
  what: string,
): void => {
  const map = doc.contents as YAMLMap;
  const had = new Set(map.items.map((p) => keyOf(p.key)));
  for (const edit of edits) {
    const at = edit.path;
    if (at.length === 0) throw new InputError("a change names no key");
    if (typeof at[0] !== "string" || !keys.has(at[0]))
      throw new InputError(`${what} has no ${String(at[0])}`);
    // A fact written is a fact looked at: a guess New made for it is a guess no more.
    clearGuess(doc, at);
    // A count names items of a list, one item too: it is checked against the list it names.
    if (edit.insert !== undefined || edit.moveTo !== undefined || edit.count !== undefined)
      listEdit(doc, edit);
    else if (
      at[0] === "title" &&
      at.length === 1 &&
      (typeof edit.value !== "string" || !edit.value.trim())
    )
      throw new InputError("a page needs a title");
    else if (edit.value === undefined || edit.value === null || edit.value === "") doc.deleteIn(at);
    else doc.setIn(at, nodeFor(doc, at, edit.value));
  }
  for (const key of keys) if (!had.has(key)) placeKey(map, key, keys);
};

/**
 * Writes changes into the page an address shows, at once, over the version the panel read.
 *
 * @returns The page as it is now.
 * @throws StaleError when the file changed since `stamp`; InputError for a page with no document
 *   or a title taken away.
 */
export const writePage = (
  content: string,
  address: string,
  stamp: string,
  edits: readonly Edit[],
): PageView => {
  const { path, was, now } = pageWrite(content, address, stamp, edits);
  if (now !== was) writeWhole(path, now);
  return readPage(content, address) as PageView;
};

/** The kind's problems with a page document's facts, by field; none for a page of no kind. */
const factProblems = (
  content: string,
  folder: string,
  doc: Readonly<Record<string, unknown>>,
): Map<string, string> => {
  const kind = kindAt(folder, isRecord(doc["facts"]) ? doc["facts"] : {});
  return kind ? checkFacts(kind, siteIn(content), doc as Short) : new Map();
};

/**
 * Why a write of a page's facts is refused: the first of the kind's rules it would break that the
 * file doesn't break already, so nothing the site's build refuses is written by the panel, while
 * a page broken by hand can still be put right a field at a time. A write of the body alone is
 * its editors' own to check.
 */
const factsRefusal = (
  content: string,
  folder: string,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  edits: readonly Edit[],
): string | undefined => {
  if (edits.every((e) => e.path[0] === "body")) return undefined;
  const had = factProblems(content, folder, before);
  for (const [id, message] of factProblems(content, folder, after))
    if (id !== "body" && had.get(id) !== message)
      return `${id ? `${id.replace(/^facts\./, "")}: ` : ""}${message.split("\n")[0]}`;
  return undefined;
};

/** A page's write, made but not yet written: its file, the text it holds and the text to hold. */
export interface PageWrite {
  readonly path: string;
  readonly was: string;
  readonly now: string;
}

/**
 * Makes a page's write without writing it, so that several can be checked before any is: the
 * same refusals as {@link writePage}.
 */
export const pageWrite = (
  content: string,
  address: string,
  stamp: string,
  edits: readonly Edit[],
): PageWrite => {
  const folder = pageFolder(content, address);
  const file = folder === undefined ? undefined : pageFileOf(folder);
  const path = file === undefined ? undefined : join(content, file);
  if (path === undefined || !existsSync(path))
    throw new InputError(`${address} has no page.yaml to write to`);
  const was = readFileSync(path, "utf8");
  if (stampOf(was) !== stamp) throw new StaleError(`${file} changed since the panel read it`);
  const doc = parsed(was, file as string);
  if (!isMap(doc.contents)) throw new InputError(`${file} isn't a page document`);
  // A page document is a map (checked above), so what it reads as is a record.
  const before = doc.toJS() as Record<string, unknown>;
  editDocument(doc, edits, PAGE_KEYS, "a page document");
  const refused = factsRefusal(
    content,
    folder as string,
    before,
    doc.toJS() as Record<string, unknown>,
    edits,
  );
  if (refused) throw new InputError(`${file} would be refused: ${refused}`);
  const now = formatYaml(
    path,
    keepLines(was, doc.toString({ lineWidth: 0, flowCollectionPadding: false })),
  );
  return { path, was, now };
};

/** One page the site has, for Search: its address and title. */
export interface PageLink {
  readonly address: string;
  readonly title: string;
  /** Its kind, when its folder has one. */
  readonly kind?: string;
}

/** Every page document in the content folder, Home first, then by address. */
export const pagesIn = (content: string): PageLink[] =>
  pageFolders(content)
    .map((folder) => {
      const data: unknown = parseDocument(
        readFileSync(join(content, pageFileOf(folder)), "utf8"),
      ).toJS();
      const title = isRecord(data) && typeof data["title"] === "string" ? data["title"] : folder;
      const facts = isRecord(data) && isRecord(data["facts"]) ? data["facts"] : {};
      const kind = kindAt(folder, facts)?.name;
      const link: PageLink = { address: shownAt(folder), title };
      return kind === undefined ? link : Object.assign(link, { kind });
    })
    .toSorted((a, b) =>
      a.address === "/" ? -1 : b.address === "/" ? 1 : a.address.localeCompare(b.address),
    );
