// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Items' own files in the site's content: an album's YAML, a project's or recipe's front matter,
 * a talk's or paper's YAML, a hosted post's front matter. catalog reads their titles and edits
 * them in place, keeping every comment and the rest of the file as it was.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Document, isMap, parseDocument } from "yaml";
import { type ItemKind, itemPath, type MediaRecord, SLUG } from "@markurtz/media-contract/records";
import { emptyRecord, itemOf, quoteAmbiguous, type Item } from "./records.ts";
import { contentDir } from "../shared/site.ts";

/** Where each kind's files live in the content folder, and whether the facts are front matter. */
const PLACES: Partial<
  Record<ItemKind, { readonly dir: string; readonly ext: string; readonly front: boolean }>
> = {
  album: { dir: "studio", ext: ".yaml", front: false },
  project: { dir: "projects", ext: ".md", front: true },
  recipe: { dir: "recipes", ext: ".cook", front: true },
  talk: { dir: "talks", ext: ".yaml", front: false },
  paper: { dir: "research", ext: ".yaml", front: false },
};

/** The field each kind keeps its one-line summary in. */
export const SUMMARY_FIELD: Partial<Record<ItemKind, string>> = {
  album: "moment",
  project: "desc",
  post: "excerpt",
};

/** The field that repeats an item's short name inside its file, for kinds that have one. */
const NAME_FIELD: Partial<Record<ItemKind, string>> = { album: "slug", talk: "id", paper: "id" };

/**
 * A post's own file: a hosted post's `<yyyy-mm>-<slug>/index.mdx`, or a linked post's
 * `<yyyy-mm>-<slug>.yaml`.
 */
const postFile = (slug: string): string | undefined => {
  const dir = join(contentDir(), "posts");
  if (!existsSync(dir)) return undefined;
  // In name order, as the list takes them: the first of one short name stands.
  for (const f of readdirSync(dir).toSorted()) {
    const linked = f.endsWith(".yaml");
    if (f.replace(/\.yaml$/, "").replace(/^\d{4}-\d{2}-/, "") !== slug) continue;
    const file = linked ? join(dir, f) : join(dir, f, "index.mdx");
    if (existsSync(file)) return file;
  }
  return undefined;
};

/**
 * Where an item's own file would be, whether or not it is there yet.
 *
 * @returns The path, or undefined for a kind with no files in the site (galleries, experiments)
 *   and a post that has no file.
 */
export const itemFileOf = (item: Pick<Item, "kind" | "slug">): string | undefined => {
  if (item.kind === "post") return postFile(item.slug);
  const place = PLACES[item.kind];
  return place ? join(contentDir(), place.dir, `${item.slug}${place.ext}`) : undefined;
};

/** An item named by a file in the content folder, and that file. */
export interface ItemFile {
  readonly item: Item;
  readonly file: string;
}

/** A kind's items, one per file of its folder; a name starting `_` is an example. */
const itemsIn = (kind: ItemKind, dir: string, ext: string): ItemFile[] => {
  const at = join(contentDir(), dir);
  if (!existsSync(at)) return [];
  return readdirSync(at)
    .filter((f) => f.endsWith(ext) && !f.startsWith("_"))
    .map((f) => ({ slug: f.slice(0, -ext.length), file: join(at, f) }))
    .filter(({ slug }) => SLUG.test(slug))
    .map(({ slug, file }) => ({ item: { kind, slug, path: itemPath(kind, slug) }, file }));
};

/** The posts: hosted ones (`<yyyy-mm>-<slug>/index.mdx`) and linked ones (`<yyyy-mm>-<slug>.yaml`). */
const postsIn = (): ItemFile[] => {
  const at = join(contentDir(), "posts");
  if (!existsSync(at)) return [];
  return readdirSync(at)
    .toSorted()
    .filter((f) => !f.startsWith("_"))
    .flatMap((f) => {
      const hosted = join(at, f, "index.mdx");
      const file = f.endsWith(".yaml") ? join(at, f) : existsSync(hosted) ? hosted : undefined;
      const slug = f.replace(/\.yaml$/, "").replace(/^\d{4}-\d{2}-/, "");
      return file && SLUG.test(slug)
        ? [{ item: { kind: "post" as const, slug, path: itemPath("post", slug) }, file }]
        : [];
    });
};

/**
 * Every item the site has a file for: albums, projects, recipes, talks, papers and posts, whether
 * or not any media has been sent for it yet. Client galleries and experiments have no files here.
 */
export const allItems = (): ItemFile[] => {
  const all = [
    ...Object.entries(PLACES).flatMap(([kind, place]) =>
      itemsIn(kind as ItemKind, place.dir, place.ext),
    ),
    ...postsIn(),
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

/** Whether a file's facts are front matter between `---` lines. */
const isFront = (file: string): boolean => !file.endsWith(".yaml");

/** A file's facts as a YAML document, and the body after its front matter. */
const open = (file: string): { doc: Document; body: string | undefined } => {
  const text = readFileSync(file, "utf8");
  if (!isFront(file)) return { doc: parseDocument(text), body: undefined };
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n[\s\S]*)?$/.exec(text);
  if (!m) throw new Error(`${file}: no front matter between --- lines`);
  return { doc: parseDocument(m[1] as string), body: m[2] ?? "\n" };
};

/** Writes a file's facts back, with its body. */
const save = (file: string, doc: Document, body: string | undefined): void => {
  const facts = doc.toString({ lineWidth: 0 });
  writeFileSync(file, body === undefined ? facts : `---\n${facts}---${body}`);
};

/** An item's facts, as plain values. */
export const readFacts = (file: string): Record<string, unknown> => {
  const value: unknown = open(file).doc.toJS();
  return isRecord(value) ? value : {};
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Changes some of an item's facts in place, keeping its comments, its other facts and its body.
 *
 * @param file The item's file.
 * @param changes Each fact's new value; null takes it out.
 */
export const editFacts = (file: string, changes: Readonly<Record<string, unknown>>): void => {
  const { doc, body } = open(file);
  if (!isMap(doc.contents)) throw new Error(`${file}: its facts are not a map`);
  for (const [key, value] of Object.entries(changes))
    if (value === null) doc.delete(key);
    else doc.set(key, quoteAmbiguous(doc.createNode(value)));
  save(file, doc, body);
};

/**
 * Moves an item's file to its new short name, and changes the name inside it where it repeats it.
 *
 * @returns The new file.
 */
export const renameItemFile = (item: Item, slug: string): string => {
  const from = itemFileOf(item) as string;
  // A post keeps its date in front of the new name: a hosted one is a folder, a linked one a file.
  const hosted = item.kind === "post" && isFront(from);
  const [moveFrom, moveTo] =
    item.kind === "post"
      ? ((at: string) => {
          const name = basename(at, hosted ? "" : ".yaml");
          const dated = `${name.slice(0, -item.slug.length)}${slug}${hosted ? "" : ".yaml"}`;
          return [at, join(dirname(at), dated)];
        })(hosted ? dirname(from) : from)
      : [from, itemFileOf({ kind: item.kind, slug }) as string];
  if (existsSync(moveTo)) throw new Error(`${moveTo} is there already`);
  renameSync(moveFrom, moveTo);
  const to = hosted ? join(moveTo, "index.mdx") : moveTo;
  const field = NAME_FIELD[item.kind];
  if (field) editFacts(to, { [field]: slug });
  return to;
};

/** The highest `order` among a folder's items, so a new one goes last. */
export const lastOrder = (kind: "album" | "project"): number => {
  const place = PLACES[kind] as NonNullable<(typeof PLACES)[typeof kind]>;
  const dir = join(contentDir(), place.dir);
  return Math.max(
    0,
    ...readdirSync(dir)
      .filter((f) => f.endsWith(place.ext))
      .map((f) => Number(readFacts(join(dir, f))["order"]) || 0),
  );
};

/**
 * Writes a new item's file.
 *
 * @param file Where.
 * @param facts Its facts, in order.
 * @param body Its words after the front matter, for a file that has them.
 */
export const writeItemFile = (
  file: string,
  facts: Readonly<Record<string, unknown>>,
  body?: string,
): void => {
  const doc = quoteAmbiguous(new Document(facts));
  save(file, doc, isFront(file) ? `\n\n${body ?? ""}\n` : undefined);
};
