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
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isScalar, isSeq, type Document, parseDocument, type YAMLMap } from "yaml";
import { keepLines } from "../catalog/items.ts";
import { InputError } from "../shared/job.ts";
import { formatYaml, writeWhole } from "../shared/yaml.ts";
import { addressOf, folderOf, kindAt } from "@markurtz/content/kinds";
import { readSite, type Site, SITE_NAME } from "@markurtz/content/site";
import { ITEMS, parseItemPath, pathOfFolder } from "@markurtz/media-contract/records";
import { checksOf, type Failed } from "./checks.ts";
import { specsOf } from "./panel/fields/spec.ts";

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
  /** Stable for the page: `details`, `pictures`, or `body.<n>` for the nth row of the body. */
  readonly id: string;
  readonly kind: "details" | "facts" | "pictures" | Word;
  /** What the row says, in a line: a title, a text's first line, a list's kind. */
  readonly text: string;
  /** How many: pictures on the page, or a media row's or a cards row's entries. */
  readonly count?: number;
  /** The id of the element on the site the row is drawn as, to outline and scroll to. */
  readonly anchor?: string;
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
}

export type { Failed } from "./checks.ts";

/** An address with no page document: nothing to edit there. */
export interface NoPage {
  readonly address: string;
  readonly file: undefined;
}

/** One change: a key's path in the document, and its new value (undefined takes the key out). */
export interface Edit {
  readonly path: readonly (string | number)[];
  readonly value?: unknown;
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
      };
  }
};

/** How many files a page's media record lists; undefined for a page with none. */
export const picturesIn = (folder: string): number | undefined => {
  const file = join(folder, "media.yaml");
  if (!existsSync(file)) return undefined;
  const files: unknown = parseDocument(readFileSync(file, "utf8")).get("files");
  return isSeq(files) ? files.items.length : 0;
};

/** A document that parses, or an error naming the file and its first fault. */
const parsed = (text: string, file: string): Document => {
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
  "order",
  "top",
  "covers",
  "facts",
  "body",
]);

/**
 * A value as the document writes it: a list keeps the style its old list had, and a new list of
 * words or numbers is written on one line, as the format's examples are (`tags: [photo, travel]`).
 */
export const nodeFor = (
  doc: Document,
  at: readonly (string | number)[],
  value: unknown,
): unknown => {
  if (!Array.isArray(value)) return value;
  const node = doc.createNode(value);
  const old = doc.getIn(at, true);
  if (isSeq(node))
    node.flow = isSeq(old) ? Boolean(old.flow) : value.every((v) => typeof v !== "object");
  return node;
};

/** A map key's name. */
const keyOf = (key: unknown): unknown => (isScalar(key) ? key.value : key);

/** Moves a top-level key, if the page has it, before the first key the format writes after it. */
const placeKey = (map: YAMLMap, key: string): void => {
  const order = [...PAGE_KEYS];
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

/** The settings of a content folder, read. */
export const siteIn = (content: string): Site => readSite(siteFileIn(content).raw);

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

/** The rows the panel lists for a page document: Details, its body's rows, then its Pictures. */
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
  const pictures =
    picturesIn(join(content, folder)) ??
    (item && item !== "gallery" && ITEMS[item].takes.includes("image") ? 0 : undefined);
  const covers = Array.isArray(doc["covers"])
    ? doc["covers"].filter((n): n is number => Number.isInteger(n))
    : [];
  return [
    { id: "details", kind: "details", text: title },
    ...(facts ? [{ id: "facts", kind: "facts", text: "" } as const] : []),
    ...cook,
    ...body.flatMap((r, n) => rowOf(r, n) ?? []),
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
  const data: unknown = parsed(text, file).toJS();
  const doc = isRecord(data) ? data : {};
  const title = typeof doc["title"] === "string" ? doc["title"] : "";
  const kind = kindAt(folder, isRecord(doc["facts"]) ? doc["facts"] : {});
  const rows = rowsIn(content, folder, doc);
  const failed = checksOn(content, folder, rows);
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
  };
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
  const folder = pageFolder(content, address);
  const file = folder === undefined ? undefined : pageFileOf(folder);
  const path = file === undefined ? undefined : join(content, file);
  if (path === undefined || !existsSync(path))
    throw new InputError(`${address} has no page.yaml to write to`);
  const was = readFileSync(path, "utf8");
  if (stampOf(was) !== stamp) throw new StaleError(`${file} changed since the panel read it`);
  const doc = parsed(was, file as string);
  if (!isMap(doc.contents)) throw new InputError(`${file} isn't a page document`);
  const had = new Set(doc.contents.items.map((p) => keyOf(p.key)));
  for (const { path: at, value } of edits) {
    if (at.length === 0) throw new InputError("a change names no key");
    if (typeof at[0] !== "string" || !PAGE_KEYS.has(at[0]))
      throw new InputError(`a page document has no ${String(at[0])}`);
    if (at[0] === "title" && at.length === 1 && (typeof value !== "string" || !value.trim()))
      throw new InputError("a page needs a title");
    if (value === undefined || value === null || value === "") doc.deleteIn(at);
    else doc.setIn(at, nodeFor(doc, at, value));
  }
  // A key the page didn't have goes where the format writes it, not at the end.
  for (const key of PAGE_KEYS) if (!had.has(key)) placeKey(doc.contents, key);
  const now = formatYaml(
    path,
    keepLines(was, doc.toString({ lineWidth: 0, flowCollectionPadding: false })),
  );
  if (now !== was) writeWhole(path, now);
  return readPage(content, address) as PageView;
};

/** One page the site has, for Search: its address and title. */
export interface PageLink {
  readonly address: string;
  readonly title: string;
}

/** Every page document in the content folder, Home first, then by address. */
export const pagesIn = (content: string): PageLink[] =>
  pageFolders(content)
    .map((folder) => {
      const data: unknown = parseDocument(
        readFileSync(join(content, pageFileOf(folder)), "utf8"),
      ).toJS();
      const title = isRecord(data) && typeof data["title"] === "string" ? data["title"] : folder;
      return { address: shownAt(folder), title };
    })
    .toSorted((a, b) =>
      a.address === "/" ? -1 : b.address === "/" ? 1 : a.address.localeCompare(b.address),
    );
