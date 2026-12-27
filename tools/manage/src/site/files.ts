// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's files as the tool reads them: every page's `page.yaml`, the media record beside it and
 * the settings. Each is read afresh every time it is asked for, and parsed again only when its
 * words changed, so nothing read here is out of date and a list of every page costs one parse of
 * each. What is read is shared, so it is frozen: a caller that changes a document parses its text
 * itself.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "@markurtz/content/guards";
import { addressOf, type Kind, kindAt } from "@markurtz/content/kinds";
import { readSite, type Site, SITE_NAME } from "@markurtz/content/site";
import { fileKey, pathOfFolder, RECORD_NAME } from "@markurtz/media-contract/records";
import { type Document, parseDocument } from "yaml";
import { InputError } from "../shared/job.ts";

/** A text's stamp: its hash, cut short. */
export const stampOf = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

/** A YAML file of the site as read. */
interface Read {
  readonly text: string;
  /** What it holds, as far as it parses. */
  readonly data: unknown;
  /** Why it doesn't parse, in a line; undefined when it does. */
  readonly fault?: string;
}

/** Each file as last parsed, by its path: used again while its words are the same. */
const parses = new Map<string, Read>();

/** A value nothing can change any more, at any depth. */
const frozen = <T>(value: T): T => {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const held of Object.values(value)) frozen(held);
  return Object.freeze(value);
};

/** The first line of what an error says. */
const lineOf = (error: Error): string => error.message.split("\n")[0] as string;

/** What a YAML text holds, and its first fault. */
const parseOf = (text: string): Read => {
  const doc = parseDocument(text);
  const [error] = doc.errors;
  try {
    const data = frozen(doc.toJS() as unknown);
    return error ? { text, data, fault: lineOf(error) } : { text, data };
  } catch (thrown) {
    // An alias to nothing parses, and fails only as it is read.
    return { text, data: undefined, fault: lineOf(error ?? (thrown as Error)) };
  }
};

/** A YAML file, read; undefined for one that isn't there. */
const readFile = (file: string): Read | undefined => {
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, "utf8");
  const kept = parses.get(file);
  if (kept?.text === text) return kept;
  const read = parseOf(text);
  parses.set(file, read);
  return read;
};

/** A document that parses, or an error naming the file and its first fault. */
export const parsed = (text: string, file: string): Document => {
  const doc = parseDocument(text);
  const [error] = doc.errors;
  if (error) throw new InputError(`${file}: ${error.message.split("\n")[0]?.replace(/:$/, "")}`);
  return doc;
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

/** A page's document, read. */
export interface PageFile {
  /** Its folder under the content folder: `""` for Home. */
  readonly folder: string;
  readonly text: string;
  readonly stamp: string;
  /** What it holds; nothing for a file that isn't a map. */
  readonly doc: Readonly<Record<string, unknown>>;
  readonly facts: Readonly<Record<string, unknown>>;
  /** Its kind; none for a folder no kind holds. */
  readonly kind: Kind | undefined;
  /** Its title, or its folder when it has none (`Home` for Home). */
  readonly title: string;
  readonly draft: boolean;
  /** Why it doesn't parse, in a line; undefined when it does. */
  readonly fault: string | undefined;
}

/** A page document's title, or its folder's name for it when it has none. */
export const titleIn = (doc: unknown, folder: string): string =>
  isRecord(doc) && typeof doc["title"] === "string" ? doc["title"] : folder || "Home";

/** A page document's facts, as written. */
export const factsIn = (doc: unknown): Readonly<Record<string, unknown>> =>
  isRecord(doc) && isRecord(doc["facts"]) ? doc["facts"] : {};

/** A page folder's document, read; undefined for a folder with none. */
export const pageAt = (content: string, folder: string): PageFile | undefined => {
  const read = readFile(join(content, pageFileOf(folder)));
  if (!read) return undefined;
  const doc = isRecord(read.data) ? read.data : {};
  const facts = factsIn(doc);
  return {
    folder,
    text: read.text,
    stamp: stampOf(read.text),
    doc,
    facts,
    kind: kindAt(folder, facts),
    title: titleIn(doc, folder),
    draft: doc["draft"] === true,
    fault: read.fault,
  };
};

/** Every page of the content folder, read. */
export const pagesOf = (content: string): PageFile[] =>
  pageFolders(content).flatMap((folder) => pageAt(content, folder) ?? []);

/** Every page's title, by the address the site shows it at. */
export const titlesIn = (content: string): Map<string, string> =>
  new Map(pagesOf(content).map((p) => [shownAt(p.folder), p.title]));

/** One page the site has, for Search: its address and title. */
export interface PageLink {
  readonly address: string;
  readonly title: string;
  /** Its kind, when its folder has one. */
  readonly kind?: string;
}

/** Every page document in the content folder, Home first, then by address. */
export const pagesIn = (content: string): PageLink[] =>
  pagesOf(content)
    .map(({ folder, title, kind }): PageLink => {
      const link: PageLink = { address: shownAt(folder), title };
      return kind ? Object.assign(link, { kind: kind.name }) : link;
    })
    .toSorted((a, b) =>
      a.address === "/" ? -1 : b.address === "/" ? 1 : a.address.localeCompare(b.address),
    );

/** A page's media record, read. */
export interface RecordFile {
  /** What it holds; nothing for one that isn't a map or doesn't parse. */
  readonly data: Readonly<Record<string, unknown>>;
  /** Its files' entries, as written. */
  readonly files: readonly Readonly<Record<string, unknown>>[];
  /** Why it doesn't parse, in a line; undefined when it does. */
  readonly fault: string | undefined;
}

/** The media record in a page's folder; undefined for a page with none. */
export const recordIn = (folder: string): RecordFile | undefined => {
  const read = readFile(join(folder, RECORD_NAME));
  if (!read) return undefined;
  const data = !read.fault && isRecord(read.data) ? read.data : {};
  const files = Array.isArray(data["files"]) ? data["files"].filter(isRecord) : [];
  return { data, files, fault: read.fault };
};

/** How many files a page's media record lists; undefined for a page with none. */
export const picturesIn = (folder: string): number | undefined => recordIn(folder)?.files.length;

/**
 * The numbers of the files a page folder's media.yaml shows on the site: those not drafts. None
 * when it has no media.yaml.
 */
export const shownFilesIn = (folder: string, kind?: string): number[] | undefined =>
  recordIn(folder)
    ?.files.filter((f) => f["draft"] !== true && (kind === undefined || f["kind"] === kind))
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

/** The settings' text; a content folder with none yet reads as one with no labels. */
export const siteTextIn = (content: string): string => {
  const file = join(content, SITE_NAME);
  return existsSync(file) ? readFileSync(file, "utf8") : "labels: {}\n";
};

/** The settings of a content folder, as written: for Settings and the forms' label lists. */
export const siteFileIn = (content: string): { raw: unknown; stamp: string } => {
  const text = siteTextIn(content);
  return { raw: parsed(text, SITE_NAME).toJS(), stamp: stampOf(text) };
};

/** The settings last read, by their words: every page's check reads them. */
let siteRead: { readonly text: string; readonly site: Site } | undefined;

/** The settings of a content folder, read; read again only once their words change. */
export const siteIn = (content: string): Site => {
  const text = siteTextIn(content);
  if (siteRead?.text !== text) siteRead = { text, site: readSite(parsed(text, SITE_NAME).toJS()) };
  return siteRead.site;
};
