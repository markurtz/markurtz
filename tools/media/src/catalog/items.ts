// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Items' own files in the site's content: an album's, project's, recipe's or hosted post's page
 * document (`<page folder>/page.yaml`), a talk's, paper's or linked post's YAML. catalog reads
 * their titles and edits them in place, keeping every comment and the rest of the file as it was.
 *
 * @module
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  Document,
  isCollection,
  isMap,
  isNode,
  isSeq,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";
import {
  type ItemKind,
  itemPath,
  type MediaRecord,
  PAGE_NAME,
  SLUG,
} from "@markurtz/media-contract/records";
import { emptyRecord, itemOf, quoteAmbiguous, type Item } from "./records.ts";
import { contentDir } from "../shared/site.ts";

/**
 * Where each kind's files live in the content folder: a folder per item holding its page document,
 * or one YAML file per item.
 */
const PLACES: Partial<Record<ItemKind, { readonly dir: string; readonly folder: boolean }>> = {
  album: { dir: "studio/albums", folder: true },
  project: { dir: "lab/projects", folder: true },
  recipe: { dir: "lab/recipes", folder: true },
  talk: { dir: "talks", folder: false },
  paper: { dir: "research", folder: false },
};

/** Where hosted posts' folders (`<yyyy-mm>-<slug>/page.yaml`) and linked posts' files are. */
const HOSTED_DIR = "blog/posts";
const LINKED_DIR = "posts";

/**
 * The field an item's file keeps its one-line summary in: a page document's `summary`, a linked
 * post's `excerpt`; none for a kind that has none.
 */
export const summaryField = (kind: ItemKind, file: string | undefined): string | undefined =>
  kind === "album" || kind === "project" || (kind === "post" && file?.endsWith(PAGE_NAME))
    ? "summary"
    : kind === "post"
      ? "excerpt"
      : undefined;

/** The field that repeats an item's short name inside its file, for kinds that have one. */
const NAME_FIELD: Partial<Record<ItemKind, string>> = { talk: "id", paper: "id" };

/** A post's short name from its file or folder's name (`<yyyy-mm>-<slug>`). */
const postSlug = (name: string): string => name.replace(/\.yaml$/, "").replace(/^\d{4}-\d{2}-/, "");

/**
 * The posts' own files, hosted ones (`blog/posts/<yyyy-mm>-<slug>/page.yaml`) first, then linked
 * ones (`posts/<yyyy-mm>-<slug>.yaml`), each in name order; a name starting `_` is an example.
 */
const postFiles = (): { slug: string; file: string }[] => {
  const hosted = join(contentDir(), HOSTED_DIR);
  const linked = join(contentDir(), LINKED_DIR);
  return [
    ...(existsSync(hosted) ? readdirSync(hosted).toSorted() : [])
      .filter((f) => !f.startsWith("_") && existsSync(join(hosted, f, PAGE_NAME)))
      .map((f) => ({ slug: postSlug(f), file: join(hosted, f, PAGE_NAME) })),
    ...(existsSync(linked) ? readdirSync(linked).toSorted() : [])
      .filter((f) => !f.startsWith("_") && f.endsWith(".yaml"))
      .map((f) => ({ slug: postSlug(f), file: join(linked, f) })),
  ];
};

/**
 * Where an item's own file would be, whether or not it is there yet.
 *
 * @returns The path, or undefined for a kind with no files in the site (galleries, experiments)
 *   and a post that has no file.
 */
export const itemFileOf = (item: Pick<Item, "kind" | "slug">): string | undefined => {
  if (item.kind === "post") return postFiles().find((f) => f.slug === item.slug)?.file;
  const place = PLACES[item.kind];
  if (!place) return undefined;
  const dir = join(contentDir(), place.dir);
  return place.folder ? join(dir, item.slug, PAGE_NAME) : join(dir, `${item.slug}.yaml`);
};

/** An item named by a file in the content folder, and that file. */
export interface ItemFile {
  readonly item: Item;
  readonly file: string;
}

/** A kind's items, one per page folder or file; a name starting `_` is an example. */
const itemsIn = (kind: ItemKind, dir: string, folder: boolean): ItemFile[] => {
  const at = join(contentDir(), dir);
  if (!existsSync(at)) return [];
  return readdirSync(at)
    .filter((f) => !f.startsWith("_"))
    .flatMap((f) =>
      folder
        ? existsSync(join(at, f, PAGE_NAME))
          ? [{ slug: f, file: join(at, f, PAGE_NAME) }]
          : []
        : f.endsWith(".yaml")
          ? [{ slug: f.slice(0, -".yaml".length), file: join(at, f) }]
          : [],
    )
    .filter(({ slug }) => SLUG.test(slug))
    .map(({ slug, file }) => ({ item: { kind, slug, path: itemPath(kind, slug) }, file }));
};

/**
 * Every item the site has a file for: albums, projects, recipes, talks, papers and posts, whether
 * or not any media has been sent for it yet. Client galleries and experiments have no files here.
 */
export const allItems = (): ItemFile[] => {
  const all = [
    ...Object.entries(PLACES).flatMap(([kind, place]) =>
      itemsIn(kind as ItemKind, place.dir, place.folder),
    ),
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

/** How facts are written: no line folded, one-line lists and maps with no inner spaces. */
const PRINT = { lineWidth: 0, flowCollectionPadding: false } as const;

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

/**
 * Writes a file's facts back. Given the text it was read from, the lines the change didn't touch
 * keep their own form, and a change that changed nothing writes nothing.
 */
export const saveFacts = (file: string, doc: Document, was?: string): void => {
  const text = doc.toString(PRINT);
  const kept = was === undefined ? text : keepLines(was, text);
  if (kept !== was) writeFileSync(file, kept);
};

/** An item's facts, as plain values. */
export const readFacts = (file: string): Record<string, unknown> => {
  const value: unknown = openFacts(file).toJS();
  return isRecord(value) ? value : {};
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Gives a list's new entries the comments their equals had in the old list (`- 3 # the iceberg`),
 * each old entry's once.
 */
const keepItemComments = (was: YAMLSeq, now: YAMLSeq): void => {
  const old = was.items.filter(isNode);
  for (const item of now.items) {
    if (!isNode(item)) continue;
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

/**
 * Changes some of an item's facts in place, keeping its comments and its other facts.
 *
 * @param file The item's file.
 * @param changes Each fact's new value, by its dotted path (`top.covers`); null takes it out.
 */
export const editFacts = (file: string, changes: Readonly<Record<string, unknown>>): void => {
  const was = readFileSync(file, "utf8");
  const doc = openFacts(file);
  if (!isMap(doc.contents)) throw new Error(`${file}: its facts are not a map`);
  for (const [key, value] of Object.entries(changes)) setFact(doc, doc, key.split("."), value);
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
  if (!file?.endsWith(PAGE_NAME) || !existsSync(file)) return;
  const was = (readFacts(file)["top"] as { covers?: unknown[] } | undefined)?.covers ?? [];
  const covers = was.filter((c) => !gone.includes(c as number));
  if (covers.length !== was.length)
    editFacts(file, { "top.covers": covers.length ? covers : null });
};

/**
 * Moves an item's file, or its page folder with everything in it, to its new short name, and
 * changes the name inside it where it repeats it.
 *
 * @returns The new file.
 */
export const renameItemFile = (item: Item, slug: string): string => {
  const from = itemFileOf(item) as string;
  const folder = from.endsWith(PAGE_NAME);
  const at = folder ? dirname(from) : from;
  // A post keeps its date in front of the new name.
  const name = basename(at, folder ? "" : ".yaml");
  const moveTo = join(
    dirname(at),
    `${item.kind === "post" ? name.slice(0, -item.slug.length) : ""}${slug}${folder ? "" : ".yaml"}`,
  );
  if (existsSync(moveTo)) throw new Error(`${moveTo} is there already`);
  renameSync(at, moveTo);
  const to = folder ? join(moveTo, PAGE_NAME) : moveTo;
  const field = NAME_FIELD[item.kind];
  if (field) editFacts(to, { [field]: slug });
  return to;
};

/** The highest `order` among Lab's projects, so a new one goes last. */
export const lastOrder = (): number =>
  Math.max(
    0,
    ...itemsIn("project", (PLACES.project as { dir: string }).dir, true).map(
      ({ file }) => Number(readFacts(file)["order"]) || 0,
    ),
  );

/**
 * Writes a new item's page document.
 *
 * @param file Where.
 * @param facts Its keys, in order.
 */
export const writeItemFile = (file: string, facts: Readonly<Record<string, unknown>>): void => {
  mkdirSync(dirname(file), { recursive: true });
  saveFacts(file, quoteAmbiguous(new Document(facts)));
};
