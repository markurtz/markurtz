// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Items' own files in the site's content: each item's page document, `<page folder>/page.yaml`,
 * in its short form. catalog reads an item's facts as the site's model holds them, and edits them
 * in place, keeping every comment and the rest of the file as it was.
 *
 * @module
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import {
  Document,
  isCollection,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";
import {
  coverFile,
  hasCovers,
  type ItemKind,
  itemPath,
  ITEMS,
  type MediaRecord,
  PAGE_NAME,
  SLUG,
} from "@markurtz/media-contract/records";
import { factKeys, type Kind, kindAt } from "@markurtz/content/kinds";
import { type ModelPage, readPage, SHARED_KEYS, writePage } from "@markurtz/content/short";
import { labelChecks } from "./labels.ts";
import { emptyRecord, itemOf, quoteAmbiguous, type Item } from "./records.ts";
import { InputError } from "../shared/job.ts";
import { contentDir } from "../shared/site.ts";
import { formatYaml, writeWhole } from "../shared/yaml.ts";

/** Where each kind's page folders live in the content folder, one folder per item. */
const PLACES: Partial<Record<ItemKind, string>> = Object.fromEntries(
  (["album", "project", "recipe", "experiment", "talk", "paper"] as const).map((k) => [
    k,
    ITEMS[k].folder,
  ]),
);

/** Where posts' folders are, hosted or published elsewhere: `<yyyy-mm>-<slug>/page.yaml`. */
const POSTS_DIR = ITEMS.post.folder;

/**
 * The key an item's page keeps its one-line summary in, for kinds whose pages show one: albums,
 * projects and posts.
 */
export const summaryField = (kind: ItemKind, _file?: string): string | undefined =>
  kind === "album" || kind === "project" || kind === "post" ? "summary" : undefined;

/** A post's short name from its folder's name (`<yyyy-mm>-<slug>`). */
const postSlug = (name: string): string => name.replace(/^\d{4}-\d{2}-/, "");

/** The posts' page documents, `blog/posts/<yyyy-mm>-<slug>/page.yaml`, in name order; a name starting `_` is an example. */
const postFiles = (): { slug: string; file: string }[] => {
  const dir = join(contentDir(), POSTS_DIR);
  return (existsSync(dir) ? readdirSync(dir).toSorted() : [])
    .filter((f) => !f.startsWith("_") && existsSync(join(dir, f, PAGE_NAME)))
    .map((f) => ({ slug: postSlug(f), file: join(dir, f, PAGE_NAME) }));
};

/**
 * Where an item's own file would be, whether or not it is there yet.
 *
 * @returns The path, or undefined for a kind with no files in the site (galleries) and a post
 *   that has no file.
 */
export const itemFileOf = (item: Pick<Item, "kind" | "slug">): string | undefined => {
  if (item.kind === "post") return postFiles().find((f) => f.slug === item.slug)?.file;
  const dir = PLACES[item.kind];
  return dir === undefined ? undefined : join(contentDir(), dir, item.slug, PAGE_NAME);
};

/** An item named by a file in the content folder, and that file. */
export interface ItemFile {
  readonly item: Item;
  readonly file: string;
}

/** A kind's items, one per page folder; a name starting `_` is an example. */
const itemsIn = (kind: ItemKind, dir: string): ItemFile[] => {
  const at = join(contentDir(), dir);
  if (!existsSync(at)) return [];
  return readdirSync(at)
    .filter((f) => !f.startsWith("_") && existsSync(join(at, f, PAGE_NAME)))
    .map((f) => ({ slug: f, file: join(at, f, PAGE_NAME) }))
    .filter(({ slug }) => SLUG.test(slug))
    .map(({ slug, file }) => ({ item: { kind, slug, path: itemPath(kind, slug) }, file }));
};

/**
 * Every item the site has a file for: albums, projects, recipes, experiments, talks, papers and
 * posts, whether or not any media has been sent for it yet. Client galleries have no files here.
 */
export const allItems = (): ItemFile[] => {
  const all = [
    ...Object.entries(PLACES).flatMap(([kind, dir]) => itemsIn(kind as ItemKind, dir)),
    ...postFiles()
      .filter(({ slug }) => SLUG.test(slug))
      .map(({ slug, file }) => ({
        item: { kind: "post" as const, slug, path: itemPath("post", slug) },
        file,
      })),
  ];
  // Two posts of one short name (months apart) are one item: the first listed stands.
  return all.filter((f, i) => all.findIndex((g) => g.item.path === f.item.path) === i);
};

/**
 * The record a Sync starts from for an item the site has a file for but nothing has been sent to
 * yet: an empty one, a draft when the item's own file says it is one. Undefined for an item with
 * no file here, which has to be made first.
 */
export const startedRecord = (path: string): MediaRecord | undefined => {
  const own = allItems().find(({ item }) => item.path === path);
  return own ? emptyRecord(itemOf(path).kind, readFacts(own.file)["draft"] === true) : undefined;
};

/** A file's YAML document; one that doesn't parse is refused, so it is never saved over. */
export const openFacts = (file: string): Document => {
  const doc = parseDocument(readFileSync(file, "utf8"));
  const [error] = doc.errors;
  if (error) throw new Error(`${file}: ${error.message.split("\n")[0]?.replace(/:$/, "")}`);
  return doc;
};

/**
 * How facts are written: no line folded, one-line lists and maps with no inner spaces, and an
 * empty value left empty (`- section:`).
 */
const PRINT = { lineWidth: 0, flowCollectionPadding: false, nullStr: "" } as const;

/**
 * A file's new text, with every line the change didn't touch kept as it was written: its own
 * spacing, an aligned comment, `{ end: sea }`. The old text, written the app's way, is matched
 * line by line with the new; a line found in both keeps its old form. Where the old text can't be
 * matched line for line, the new text is taken as it is.
 */
export const keepLines = (was: string, now: string): string => {
  const own = was.split("\n");
  const canon = parseDocument(was).toString(PRINT).split("\n");
  if (canon.length !== own.length) return now;
  const next = now.split("\n");
  // The longest run of lines in common, from the end, then a walk from the start.
  const row = (): Uint32Array => new Uint32Array(next.length + 1);
  const most = Array.from({ length: canon.length + 1 }, row);
  for (let i = canon.length - 1; i >= 0; i--)
    for (let j = next.length - 1; j >= 0; j--)
      (most[i] as Uint32Array)[j] =
        canon[i] === next[j]
          ? ((most[i + 1] as Uint32Array)[j + 1] as number) + 1
          : Math.max(
              (most[i + 1] as Uint32Array)[j] as number,
              (most[i] as Uint32Array)[j + 1] as number,
            );
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (j < next.length)
    if (i < canon.length && canon[i] === next[j]) {
      out.push(own[i] as string);
      i++;
      j++;
    } else if (
      i < canon.length &&
      ((most[i + 1] as Uint32Array)[j] as number) >= ((most[i] as Uint32Array)[j + 1] as number)
    )
      i++;
    else out.push(next[j++] as string);
  return out.join("\n");
};

/** Whether a file is inside a folder. */
const inside = (folder: string, file: string): boolean => {
  const rel = relative(folder, file);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

/**
 * Writes a file's facts back. Given the text it was read from, the lines the change didn't touch
 * keep their own form, and a change that changed nothing writes nothing.
 */
export const saveFacts = (file: string, doc: Document, was?: string): void => {
  const text = doc.toString(PRINT);
  const lines = was === undefined ? text : keepLines(was, text);
  // The site's files are laid out as the repo's formatter lays them out; a client gallery's
  // gallery.yaml, in its folder of photos, keeps the YAML package's layout.
  if (!inside(contentDir(), file)) {
    if (lines !== was) writeWhole(file, lines);
    return;
  }
  const kept = formatYaml(file, lines);
  if (kept !== was) writeWhole(file, kept);
};

/** The kind of page a page document is, by its folder and its facts. */
export const pageKindOf = (file: string, facts: unknown): Kind | undefined =>
  kindAt(relative(contentDir(), dirname(file)).split(sep).join("/"), isRecord(facts) ? facts : {});

/** A page document's short form, its kind, and the model's view of it. */
const modelOf = (raw: unknown, file: string) => {
  const short = isRecord(raw) ? raw : {};
  const kind = pageKindOf(file, short["facts"]);
  return { kind, ...readPage(short, kind?.shape ?? { flow: "written", intro: false }) };
};

/**
 * An item's facts, as the site's model holds them: the page's shared keys, its kind's own keys
 * beside them, `top` with its layout and covers, and its intro.
 */
export const readFacts = (file: string): Record<string, unknown> =>
  modelOf(openFacts(file).toJS(), file).page;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Gives a list's new entries the comments their equals had in the old list (`- 3 # the iceberg`),
 * each old entry's once.
 */
const keepItemComments = (was: YAMLSeq, now: YAMLSeq): void => {
  const old = was.items.filter(isNode);
  for (const item of now.items.filter(isNode)) {
    const same = old.findIndex((o) => JSON.stringify(o.toJSON()) === JSON.stringify(item.toJSON()));
    const from = old[same];
    if (!from) continue;
    old.splice(same, 1);
    item.comment = from.comment ?? null;
    item.commentBefore = from.commentBefore ?? null;
  }
};

/**
 * Sets one value inside a YAML document or map, keeping its comments: the value's own, and a
 * list's entries'. A list or map written on one line stays on one line. Null takes the value out,
 * and any map that leaves empty.
 *
 * @param doc The document, for making nodes.
 * @param at The map the path starts in: the document itself, or a map inside it.
 * @param path The keys down to the value.
 */
export const setFact = (
  doc: Document,
  at: Document | YAMLMap,
  path: readonly string[],
  value: unknown,
): void => {
  if (value === null) {
    at.deleteIn(path);
    // A map the change left empty goes too.
    for (let up = path.length - 1; up > 0; up--) {
      const parent = at.getIn(path.slice(0, up), true);
      if (!isMap(parent) || parent.items.length) break;
      at.deleteIn(path.slice(0, up));
    }
    return;
  }
  const node = quoteAmbiguous(doc.createNode(value));
  const was = at.getIn(path, true);
  if (isNode(was) && isNode(node)) {
    node.comment = was.comment ?? null;
    node.commentBefore = was.commentBefore ?? null;
  }
  if (isCollection(was) && isCollection(node)) node.flow = was.flow === true;
  if (isSeq(was) && isSeq(node)) keepItemComments(was, node);
  at.setIn(path, node);
};

/** The order page.yaml's keys are written in; a key not named here goes after them. */
const KEY_ORDER: readonly string[] = [...SHARED_KEYS, "top", "covers", "facts", "body"];

/** A page key's place in page.yaml's order. */
const rank = ({ key }: { key: unknown }): number => {
  const at = KEY_ORDER.indexOf(String(isScalar(key) ? key.value : key));
  return at < 0 ? KEY_ORDER.length : at;
};

/** Moves the key last added to a page document to its place among the others. */
const inOrder = (doc: Document): void => {
  const map = doc.contents as YAMLMap;
  const moved = map.items.pop() as (typeof map.items)[number];
  const to = map.items.findIndex((p) => rank(p) > rank(moved));
  map.items.splice(to < 0 ? map.items.length : to, 0, moved);
};

/** Sets a page's intro, its first text row: a new one goes in first, null takes it out. */
const setIntro = (doc: Document, had: boolean, value: unknown): void => {
  const body = doc.get("body", true);
  if (had && isSeq(body)) {
    const row = body.get(0, true);
    if (value === null) body.delete(0);
    else if (isMap(row)) setFact(doc, row, ["text"], value);
    if (!body.items.length) doc.delete("body");
    return;
  }
  if (value === null) return;
  const row = doc.createNode({ text: value });
  if (isSeq(body)) body.items.unshift(row);
  else doc.set("body", doc.createNode([row]));
};

/**
 * Changes some of an item's facts in place, keeping its comments and its other facts. Each fact
 * is named as the model names it, and is written where page.yaml keeps it: a kind's own key
 * under `facts`, `top.covers` as `covers`, the intro as the first text row.
 *
 * @param file The item's page document.
 * @param changes Each fact's new value, by its dotted path (`top.covers`); null takes it out.
 */
export const editFacts = (file: string, changes: Readonly<Record<string, unknown>>): void => {
  const was = readFileSync(file, "utf8");
  const doc = openFacts(file);
  if (!isMap(doc.contents)) throw new Error(`${file}: its facts are not a map`);
  const { kind, page, where } = modelOf(doc.toJS(), file);
  for (const [key, value] of Object.entries(changes)) {
    const path = key.split(".");
    if (path[0] === "intro" && !kind?.shape.intro)
      throw new Error(`${file}: this kind of page has no intro: its words are text rows`);
    if (path[0] === "intro") setIntro(doc, typeof page["intro"] === "string", value);
    else {
      const had = doc.has(where(path)[0]);
      setFact(doc, doc, where(path).map(String), value);
      if (!had && value !== null) inOrder(doc);
    }
  }
  saveFacts(file, doc, was);
};

/**
 * Takes files out of an item's page covers, once they are out of its record: a page names no
 * picture its record doesn't have. An item with no page document, or no covers, is left as it is.
 *
 * @param item The item.
 * @param gone The files' numbers.
 */
export const dropCovers = (item: Item, gone: readonly number[]): void => {
  const file = itemFileOf(item);
  if (!file || !existsSync(file)) return;
  const was = (readFacts(file)["top"] as { covers?: unknown[] } | undefined)?.covers ?? [];
  const covers = was.filter((c) => !gone.includes(c as number));
  if (covers.length !== was.length)
    editFacts(file, { "top.covers": covers.length ? covers : null });
};

/**
 * Keeps the cover a page shows while it has none chosen: one that opens with its first picture
 * would open with another once a file earlier than it goes on, so that first picture is written
 * as its cover then. A page with covers, or whose first picture stays first, is left as it is.
 *
 * @param path The item's page path.
 * @param before Its record as the page shows it now.
 * @param after Its record once the files go on.
 * @returns The cover written, if one was.
 */
export const keepCover = (
  path: string,
  before: MediaRecord,
  after: MediaRecord,
): number | undefined => {
  if (!hasCovers(path)) return undefined;
  const file = itemFileOf(itemOf(path));
  if (!file || !existsSync(file)) return undefined;
  const covers = (readFacts(file)["top"] as { covers?: unknown[] } | undefined)?.covers ?? [];
  const shown = coverFile(before)?.n;
  if (covers.length || shown === undefined || coverFile(after)?.n === shown) return undefined;
  editFacts(file, { "top.covers": [shown] });
  return shown;
};

/**
 * The folder an item's page is in.
 *
 * @throws InputError for an item that has no page of its own to move.
 */
const pageFolderOf = (item: Item): string => {
  const file = itemFileOf(item);
  if (file === undefined) throw new InputError(`${item.path} has no page of its own to rename`);
  return dirname(file);
};

/** The folder an item's page moves to under a new short name. */
export const renamedFolder = (item: Item, slug: string): string => {
  const at = pageFolderOf(item);
  // A post keeps its month in front of the new name.
  const name = basename(at);
  return join(
    dirname(at),
    `${item.kind === "post" ? name.slice(0, -item.slug.length) : ""}${slug}`,
  );
};

/**
 * Moves an item's page folder, with everything in it, to its new short name.
 *
 * @returns The new page document.
 */
export const renameItemFile = (item: Item, slug: string): string => {
  const at = pageFolderOf(item);
  const moveTo = renamedFolder(item, slug);
  if (existsSync(moveTo)) throw new Error(`${moveTo} is there already`);
  renameSync(at, moveTo);
  return join(moveTo, PAGE_NAME);
};

/**
 * Writes a new item's page document, in its short form.
 *
 * @param file Where.
 * @param facts Its keys as the model holds them, in order.
 */
export const writeItemFile = (file: string, facts: Readonly<Record<string, unknown>>): void => {
  const kind = pageKindOf(file, {});
  if (!kind) throw new Error(`${file} is in no kind's folder`);
  const page: ModelPage = { flow: kind.shape.flow, sections: [], blocks: [], ...facts };
  mkdirSync(dirname(file), { recursive: true });
  saveFacts(
    file,
    quoteAmbiguous(new Document(writePage(page, kind.shape, factKeys(kind, labelChecks())))),
  );
};
