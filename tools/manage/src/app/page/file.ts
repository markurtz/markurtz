// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An album's page document in the site: reading it for the Page view, and writing the edits made
 * there into it. The document is Mark's own file, in its short form (page.yaml's `body` rows), so
 * a write changes only what the edits changed: a row the edits left as it was keeps its comments
 * and how it was written. A write is refused when the file changed since the edits were made, or when the page it
 * would make fails the build's checks.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { Document, isMap, isPair, isScalar, isSeq, type YAMLMap, type YAMLSeq } from "yaml";
import { pageIssues } from "@markurtz/page-format/checks";
import { galleryPageSchema } from "@markurtz/page-format/schema";
import { factKeys, kindSchema, type Kind } from "@markurtz/page-format/kinds";
import {
  readPage as readShort,
  ROW_WORDS,
  writePage as writeShort,
  type ModelPage,
} from "@markurtz/page-format/short";
import { hasCovers, PAGE_NAME, type MediaRecord } from "@markurtz/media-contract/records";
import { itemFileOf, openFacts, pageKindOf, saveFacts, setFact } from "../../catalog/items.ts";
import { labelChecks } from "../../catalog/labels.ts";
import { itemOf, quoteAmbiguous } from "../../catalog/records.ts";
import { folderTitle } from "../../catalog/new.ts";
import { GALLERY_YAML, PAGE_KEYS } from "../../sync/gallery.ts";
import { InputError } from "../../shared/job.ts";
import { siteDir } from "../../shared/site.ts";
import { applyEdit, EMPTY, type Editable, type PageDraft, replay } from "./edits.ts";

/** An album's page as the Page view reads it. */
export interface PageRead {
  /** A page document in the site, or none for an item without one (a talk, a paper). */
  readonly kind: "page" | "none";
  /** Its file, from the site's folder. */
  readonly file?: string;
  /** A stamp of its layout as read: edits are made on it, and a Sync refuses one changed since. */
  readonly stamp: string;
  /** Its layout; empty when it has none, or can't be read. */
  readonly layout: Editable;
  /** What its top shows besides its covers. */
  readonly head: { readonly title?: string; readonly summary?: string; readonly date?: string };
  /** Why it can't be edited here, when it can't: the file's own problems, each on a line. */
  readonly problems: readonly string[];
}

/**
 * A stamp of a page's layout: its top's look, intro, flow, sections and blocks, as read. The
 * app's own writes to the page (its title and summary in Details, a cover set or taken away)
 * leave it as it was, so they never make waiting edits stale; covers are laid over as they are
 * then.
 */
const stampOf = (layout: Editable): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        layout.top?.layout,
        layout.intro,
        layout.flow,
        layout.sections,
        layout.blocks,
      ]),
    )
    .digest("hex")
    .slice(0, 16);

/**
 * The folder a client gallery's gallery.yaml sits in: the first of its folders that is plugged in,
 * else its first.
 */
export const galleryFolderIn = (
  folders: readonly { readonly path: string }[] | undefined,
): string | undefined => (folders?.find((f) => existsSync(f.path)) ?? folders?.[0])?.path;

/** The page document's file of an album, when its kind has one. */
export const pageFileOf = (album: string, folder?: string): string | undefined => {
  if (itemOf(album).kind === "gallery")
    return folder === undefined ? undefined : join(folder, GALLERY_YAML);
  if (!hasCovers(album)) return undefined;
  const file = itemFileOf(itemOf(album));
  return file?.endsWith(PAGE_NAME) ? file : undefined;
};

/** A schema's issues, each as `path: message`. */
const issuesOf = (error: {
  readonly issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[];
}): string[] =>
  error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message));

/**
 * A client gallery's page, from its folder's gallery.yaml: the keys that lay it out, its title and
 * date over the top. With no gallery.yaml it is empty, titled after the folder: an edit makes one.
 */
const readGalleryYaml = (file: string): PageRead => {
  const folder = basename(join(file, ".."));
  const empty = { kind: "page" as const, file, layout: EMPTY, stamp: stampOf(EMPTY) };
  // A folder on a drive that isn't plugged in has a gallery.yaml that can't be read or written.
  if (!existsSync(dirname(file)))
    return { ...empty, stamp: "none", head: {}, problems: [`${dirname(file)} isn't plugged in`] };
  if (!existsSync(file))
    return { ...empty, head: { title: folderTitle(folder) || folder }, problems: [] };
  let value: Record<string, unknown>;
  try {
    value = (openFacts(file).toJS() ?? {}) as Record<string, unknown>;
  } catch (error) {
    return { ...empty, stamp: "none", head: {}, problems: [(error as Error).message] };
  }
  const head = {
    title: typeof value["title"] === "string" ? value["title"] : folderTitle(folder) || folder,
    ...(typeof value["date"] === "string" && { date: value["date"] }),
  };
  const read = galleryPageSchema.safeParse(
    Object.fromEntries(PAGE_KEYS.flatMap((k) => (value[k] === undefined ? [] : [[k, value[k]]]))),
  );
  if (!read.success) return { ...empty, stamp: "none", head, problems: issuesOf(read.error) };
  const { top, intro, flow, sections, blocks } = read.data;
  const layout: Editable = {
    ...(top ? { top } : {}),
    ...(intro === undefined ? {} : { intro }),
    flow,
    sections,
    blocks,
  };
  return { kind: "page", file, stamp: stampOf(layout), layout, head, problems: [] };
};

/** Reads an album's page document. */
export const readPage = (album: string, folder?: string): PageRead => {
  const file = pageFileOf(album, folder);
  const none = { stamp: "none", layout: EMPTY, head: {}, problems: [] };
  if (file === undefined) return { kind: "none", ...none };
  if (itemOf(album).kind === "gallery") return readGalleryYaml(file);
  const shown = relative(siteDir(), file);
  if (!existsSync(file))
    return { kind: "page", ...none, file: shown, problems: [`${shown} isn't there`] };
  let value: unknown;
  try {
    value = openFacts(file).toJS();
  } catch (error) {
    return { kind: "page", ...none, file: shown, problems: [(error as Error).message] };
  }
  const model = modelIn(file, value);
  if (!model.ok) return { kind: "page", ...none, file: shown, problems: model.problems };
  const { top, intro, flow, sections, blocks, title, summary, date } = model.page;
  const layout: Editable = {
    ...(top ? { top } : {}),
    ...(intro === undefined ? {} : { intro }),
    flow,
    sections,
    blocks,
  };
  return {
    kind: "page",
    file: shown,
    stamp: stampOf(layout),
    layout,
    head: { title, ...(summary === undefined ? {} : { summary }), ...(date && { date }) },
    problems: [],
  };
};

/** A page document's kind: every item's page is in its kind's folder. */
const kindIn = (file: string, value: unknown): Kind =>
  pageKindOf(file, (value as { facts?: unknown } | null)?.facts) as Kind;

/** A page in the model, as the site checks it. */
type Checked = Editable & {
  readonly title: string;
  readonly summary?: string;
  readonly date?: string;
};

/**
 * A page document's short form read into the site's model and checked as the build checks it;
 * its problems, each by where it is in page.yaml, when it fails.
 */
const modelIn = (
  file: string,
  value: unknown,
): { ok: true; page: Checked } | { ok: false; problems: string[] } => {
  const kind = kindIn(file, value);
  const read = readShort(value ?? {}, kind.shape);
  const at = (path: readonly PropertyKey[]) => read.where(path).join(".");
  if (read.issues.length)
    return {
      ok: false,
      problems: read.issues.map((i) =>
        i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message,
      ),
    };
  const checked = kindSchema(kind, labelChecks()).safeParse(read.page);
  if (!checked.success)
    return {
      ok: false,
      problems: checked.error.issues.map((i) =>
        i.path.length ? `${at(i.path)}: ${i.message}` : i.message,
      ),
    };
  return { ok: true, page: checked.data as unknown as Checked };
};

/** Whether two values are the same, as JSON. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A plain object, not a list. */
const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The order a new section's or block's keys are written in; any others follow. */
const KEY_ORDER = ["id", "type", "title", "at", "width", "text", "places", "look", "rule"];

/** A new section or block as a node: its keys in order, a small `at` on one line. */
const newNode = (doc: Document, entry: Record<string, unknown>): YAMLMap => {
  const keys = Object.keys(entry).toSorted(
    (a, b) =>
      (KEY_ORDER.indexOf(a) + 1 || KEY_ORDER.length + 1) -
      (KEY_ORDER.indexOf(b) + 1 || KEY_ORDER.length + 1),
  );
  const node = quoteAmbiguous(
    doc.createNode(Object.fromEntries(keys.map((k) => [k, entry[k]]))),
  ) as YAMLMap;
  const at = node.get("at", true);
  if (isMap(at)) at.flow = true;
  compact(node);
  return node;
};

/** Writes each list of plain values inside a new node on one line: `what: [Ice]`. */
const compact = (node: unknown): void => {
  if (isSeq(node) && node.items.every(isScalar)) node.flow = true;
  if (isSeq(node) || isMap(node))
    for (const item of node.items) compact(isPair(item) ? item.value : item);
};

/** Sets a value that wasn't there before, its lists of plain values on one line. */
const setNew = (doc: Document, at: Document | YAMLMap, path: readonly string[], value: unknown) => {
  const had = at.hasIn(path);
  setFact(doc, at, path, value);
  if (!had && value !== null) compact(at.getIn(path, true));
};

/** Changes a map in place to hold `next`, key by key, where it differs from `was`. */
const updateMap = (
  doc: Document,
  node: YAMLMap,
  was: Record<string, unknown>,
  next: Record<string, unknown>,
): void => {
  for (const key of new Set([...Object.keys(was), ...Object.keys(next)])) {
    if (same(was[key], next[key])) continue;
    const inner = node.get(key, true);
    if (isPlain(was[key]) && isPlain(next[key]) && isMap(inner))
      updateMap(doc, inner, was[key], next[key]);
    else setNew(doc, node, [key], next[key] ?? null);
  }
};

/**
 * Changes a list of sections or blocks in place to hold `next`: an entry kept (by its id) stays
 * the node it was, with its comments, changed only where it differs; a new one is added; one gone
 * is taken out. Empty, the key goes.
 */
const updateList = (
  doc: Document,
  key: "sections" | "blocks",
  was: readonly { readonly id: string }[],
  next: readonly { readonly id: string }[],
): void => {
  if (same(was, next)) return;
  if (!next.length) {
    doc.delete(key);
    return;
  }
  const seq = doc.get(key, true);
  if (!isSeq(seq)) {
    doc.set(
      key,
      doc.createNode(next.map((e) => newNode(doc, e as unknown as Record<string, unknown>))),
    );
    return;
  }
  // A comment over the list's first entry is the list's own to the reader: it goes with that entry.
  const first = seq.items[0];
  if (seq.commentBefore && isMap(first) && !first.commentBefore) {
    first.commentBefore = seq.commentBefore;
    seq.commentBefore = null;
  }
  const nodes = new Map<string, YAMLMap>();
  for (const item of (seq as YAMLSeq).items)
    if (isMap(item)) nodes.set(String(item.get("id")), item);
  const before = new Map(was.map((e) => [e.id, e as unknown as Record<string, unknown>]));
  seq.items = next.map((entry) => {
    const own = entry as unknown as Record<string, unknown>;
    const node = nodes.get(entry.id);
    if (!node) return newNode(doc, own);
    updateMap(doc, node, before.get(entry.id) ?? {}, own);
    return node;
  });
};

/** A layout as the model's keys, `top` and `intro` left undefined where it has none, so they go. */
const layoutKeys = (layout: Editable): Record<string, unknown> => ({
  top: layout.top,
  intro: layout.intro,
  flow: layout.flow,
  sections: layout.sections,
  blocks: layout.blocks,
});

/** Each body row's id in the model, by the row's place; none for a row that is the intro or a section's words. */
const rowIds = (short: unknown, kind: Kind): (string | undefined)[] => {
  const { page, where } = readShort(short ?? {}, kind.shape);
  const ids: (string | undefined)[] = [];
  for (const key of ["sections", "blocks"] as const)
    (page[key] as { id: string }[]).forEach((entry, i) => {
      ids[where([key, i])[1] as number] = entry.id;
    });
  return ids;
};

/** A body row's word: the key it starts with, such as `note`. */
const wordOf = (row: Record<string, unknown>): string | undefined =>
  ROW_WORDS.find((w) => w in row);

/**
 * Writes a page's new short form into its document, keeping everything it didn't change: a key
 * left as it was keeps its node, and a body row keeps its own, with its comments, changed only
 * where it differs: a row is the same row while it is the same section or block, by its id.
 */
const mergeShort = (doc: Document, kind: Kind, next: Record<string, unknown>): void => {
  const was = (doc.toJS() ?? {}) as Record<string, unknown>;
  for (const key of new Set([...Object.keys(was), ...Object.keys(next)])) {
    if (same(was[key], next[key])) continue;
    const body = doc.get(key, true);
    const rows = next[key];
    if (key === "body" && Array.isArray(rows) && !isSeq(body)) {
      doc.set(key, doc.createNode(rows.map((row: Record<string, unknown>) => newRow(doc, row))));
      continue;
    }
    if (key !== "body" || !isSeq(body) || !Array.isArray(rows)) {
      setNew(doc, doc, [key], next[key] ?? null);
      continue;
    }
    const oldRows = was[key] as Record<string, unknown>[];
    const oldIds = rowIds(was, kind);
    const newIds = rowIds(next, kind);
    const nodes = [...body.items];
    const used = new Set<number>();
    body.items = (next[key] as Record<string, unknown>[]).map((row, i) => {
      const id = newIds[i];
      // The same section or block by its id; else a row of words as it was.
      let at = id === undefined ? -1 : oldIds.findIndex((o, j) => o === id && !used.has(j));
      if (at < 0)
        at = oldRows.findIndex((o, j) => !used.has(j) && oldIds[j] === undefined && same(o, row));
      const node = nodes[at];
      if (at < 0 || !isMap(node)) return newRow(doc, row);
      used.add(at);
      const old = oldRows[at] as Record<string, unknown>;
      // An id written by hand stays while it is the one the row has.
      const kept = old["id"] !== undefined && old["id"] === id ? { ...row, id } : row;
      updateMap(doc, node, old, kept);
      return node;
    });
  }
};

/** A new body row as a node: its word first, then its id, its lists of plain values on one line. */
const newRow = (doc: Document, row: Record<string, unknown>): YAMLMap => {
  const word = wordOf(row);
  const keys = Object.keys(row).toSorted(
    (a, b) => Number(b === word) - Number(a === word) || Number(b === "id") - Number(a === "id"),
  );
  const node = quoteAmbiguous(
    doc.createNode(Object.fromEntries(keys.map((k) => [k, row[k]]))),
  ) as YAMLMap;
  compact(node);
  return node;
};

/** Writes a layout's changes into a gallery's page, keeping everything it didn't change. */
export const mergeLayout = (doc: Document, was: Editable, next: Editable): void => {
  if (!same(was.top?.layout, next.top?.layout))
    setNew(doc, doc, ["top", "layout"], next.top?.layout ?? null);
  if (!same(was.top?.covers, next.top?.covers))
    setNew(doc, doc, ["top", "covers"], next.top?.covers ?? null);
  if (!same(was.intro, next.intro)) setNew(doc, doc, ["intro"], next.intro ?? null);
  updateList(doc, "sections", was.sections, next.sections);
  updateList(doc, "blocks", was.blocks, next.blocks);
};

/** What writing a page's edits did, or with a dry run would do. */
export interface PageWritten {
  readonly file: string;
  /** The edits, by their titles. */
  readonly edits: readonly string[];
  readonly written: boolean;
}

/** A layout with the covers a Sync takes away out of its top, as the Sync itself leaves them. */
const uncovered = (layout: Editable, gone: ReadonlySet<string>): Editable => {
  const covers = layout.top?.covers;
  if (!covers?.some((c) => gone.has(String(c)))) return layout;
  const kept = covers.filter((c) => !gone.has(String(c)));
  return applyEdit(layout, { op: "top", title: "", covers: kept.length ? kept : null });
};

/**
 * Lays edits over an album's page and checks the page they make, writing nothing.
 *
 * @param record The album's media record as it will be after the Sync, for the checks.
 * @param gone The files the Sync takes away, by number: covers naming them go with them.
 * @throws InputError when the file changed since the edits were made, an edit no longer fits
 *   it, or the page they make fails a check.
 */
export const planPage = (
  album: string,
  draft: PageDraft,
  record: MediaRecord | undefined,
  folder?: string,
  gone: ReadonlySet<string> = new Set(),
): { readonly read: PageRead; readonly layout: Editable } => {
  const read = readPage(album, folder);
  const file = read.file ?? album;
  if (read.problems.length) throw new InputError(`${file}: ${read.problems.join("; ")}`);
  if (read.stamp !== draft.base)
    throw new InputError(
      `${file} changed since these page edits were made: open Page to lay them over it again`,
    );
  const { layout: edited, skipped } = replay(read.layout, draft.edits);
  if (skipped.length)
    throw new InputError(`${file}: ${skipped.map((s) => `${s.edit.title}: ${s.why}`).join("; ")}`);
  const layout = uncovered(edited, gone);
  // A gallery's page is checked against its photos as the gallery's Sync plans them.
  if (itemOf(album).kind === "gallery") {
    const checked = galleryPageSchema.safeParse(layout);
    if (!checked.success) throw new InputError(`${file}: ${issuesOf(checked.error).join("; ")}`);
    return { read, layout };
  }
  const file0 = pageFileOf(album, folder) as string;
  const value = openFacts(file0).toJS();
  const kind = kindIn(file0, value);
  const model = { ...readShort(value ?? {}, kind.shape).page, ...layoutKeys(layout) };
  const checked = kindSchema(kind, labelChecks()).safeParse(model);
  const issues = [
    ...(checked.success ? [] : issuesOf(checked.error)),
    // A kind whose page has no intro writes its words as text rows.
    ...(layout.intro !== undefined && !kind.shape.intro
      ? [`intro: a ${kind.name} page has no intro; its words are text rows`]
      : []),
    ...pageIssues(layout, {
      items: (record?.files ?? []).map((f) => ({
        id: f.n,
        who: f.tags?.who,
        what: f.tags?.what,
        scene: f.tags?.scene,
        place: f.place,
        camera: f.camera,
      })),
    }),
  ];
  if (issues.length) throw new InputError(`${file}: ${issues.join("; ")}`);
  return { read, layout };
};

/**
 * Writes an album's page edits into its page document, as {@link planPage} checked them.
 *
 * @throws InputError as {@link planPage} does.
 */
export const writePage = (
  album: string,
  draft: PageDraft,
  record: MediaRecord | undefined,
  folder?: string,
  gone?: ReadonlySet<string>,
): PageWritten => {
  const { read, layout } = planPage(album, draft, record, folder, gone);
  const file = pageFileOf(album, folder) as string;
  // A gallery with no gallery.yaml yet gets one, holding only its page.
  const was = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const doc = was === undefined ? new Document({}) : openFacts(file);
  if (itemOf(album).kind === "gallery") mergeLayout(doc, read.layout, layout);
  else {
    const kind = kindIn(file, doc.toJS());
    const page = { ...readShort(doc.toJS() ?? {}, kind.shape).page, ...layoutKeys(layout) };
    mergeShort(doc, kind, writeShort(page as ModelPage, kind.shape, factKeys(kind, labelChecks())));
  }
  saveFacts(file, doc, was);
  return { file: read.file as string, edits: draft.edits.map((e) => e.title), written: true };
};

/**
 * What a page names that a Sync takes away, each on a line: a block beside a picture that leaves,
 * a run of media that shows one, a section whose rule picks one. Covers are taken out by the Sync
 * itself. Pictures are named as the cloud names them: an item's by number, a gallery's by id.
 */
export const leavingIn = (
  layout: Editable,
  leaving: ReadonlySet<string>,
  by = "this Sync",
): string[] => [
  ...layout.blocks.flatMap((b) => {
    const at = b.at;
    const ref = at && ("before" in at ? at.before : "after" in at ? at.after : undefined);
    const shown = b.type === "media" ? b.items.filter((r) => leaving.has(String(r))) : [];
    return [
      ...(ref !== undefined && leaving.has(String(ref))
        ? [`block "${b.id}" sits by file ${ref}, which ${by} takes away`]
        : []),
      ...shown.map((r) => `block "${b.id}" shows file ${r}, which ${by} takes away`),
    ];
  }),
  ...layout.sections.flatMap((s) =>
    (s.rule?.items ?? [])
      .filter((r) => leaving.has(String(r)))
      .map((r) => `section "${s.id}" picks file ${r}, which ${by} takes away`),
  ),
];
