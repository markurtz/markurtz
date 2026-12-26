// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's labels as Settings shows and changes them: each list in site.yaml with how many pages
 * use each value, and a value added, renamed, merged into another or taken out. A rename or merge
 * changes every page that uses the value and every filter value that names it, in the same go, so
 * the site never sees one without the other. A value still in use can't be taken out.
 *
 * The media tags (`labels.media`) are the Pictures screens', and aren't listed here.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isMap, isScalar, isSeq, parseDocument, type Document } from "yaml";
import { KINDS, kindAt } from "@markurtz/content/kinds";
import { readSite, type Site, SITE_NAME, wordsOf } from "@markurtz/content/site";
import { InputError } from "../shared/job.ts";
import { writeWhole } from "../shared/yaml.ts";
import { type FieldSpec, specsOf, valueAt } from "./panel/fields/spec.ts";
import {
  type Edit,
  pageFileOf,
  pageFolders,
  shownAt,
  StaleError,
  stampOf,
  writePage,
} from "./document.ts";
import { writeSiteDoc } from "./settings.ts";
import { isRecord } from "@markurtz/content/guards";

/** One value of a list, with the pages that use it. */
export interface LabelValue {
  readonly value: string;
  /** What pages show for it. */
  readonly words: string;
  /** The addresses of the pages that use it. */
  readonly pages: readonly string[];
}

/** One list of labels, such as `software.kind`. */
export interface LabelList {
  readonly list: string;
  /** The name of the form field that takes it, such as Languages; none for a list no form takes. */
  readonly field?: string;
  readonly values: readonly LabelValue[];
}

/** Every list of labels, and the version of site.yaml they were read from. */
export interface Labels {
  readonly lists: readonly LabelList[];
  readonly stamp: string;
}

/** A field that takes a list's labels, as one kind's form holds it. */
interface LabelField {
  readonly kind: string;
  readonly path: readonly string[];
  readonly label: string;
  readonly many: boolean;
}

/** Every field of every kind that takes labels, by list. */
const labelFields = (site: Site): Map<string, LabelField[]> => {
  const out = new Map<string, LabelField[]>();
  const walk = (kind: string, fields: readonly FieldSpec[]): void => {
    for (const f of fields) {
      if (f.fields) walk(kind, f.fields);
      if (!f.labels) continue;
      const at = out.get(f.labels) ?? [];
      at.push({
        kind,
        path: f.path,
        label: f.label,
        many: f.type === "labels" || f.type === "tags",
      });
      out.set(f.labels, at);
    }
  };
  for (const kind of KINDS) walk(kind.name, specsOf(kind, site));
  return out;
};

/** One page document, read. */
interface PageDoc {
  readonly folder: string;
  /** Its page.yaml, as read. */
  readonly file: string;
  readonly text: string;
  readonly address: string;
  readonly kind: string | undefined;
  readonly doc: Readonly<Record<string, unknown>>;
  readonly stamp: string;
}

/** The list of organizations, which experience folders are named from. */
const ORGS = "orgs";

/** Every page document of the content folder. */
const pagesOf = (content: string): PageDoc[] =>
  pageFolders(content).map((folder) => {
    const file = join(content, pageFileOf(folder));
    const text = readFileSync(file, "utf8");
    const data: unknown = parseDocument(text).toJS();
    const doc = isRecord(data) ? data : {};
    return {
      folder,
      file,
      text,
      address: shownAt(folder),
      kind: kindAt(folder, isRecord(doc["facts"]) ? doc["facts"] : {})?.name,
      doc,
      stamp: stampOf(text),
    };
  });

/** Whether a page's field holds a value. */
const holds = (page: PageDoc, field: LabelField, value: string): boolean => {
  const at = valueAt(page.doc, field.path);
  return field.many ? Array.isArray(at) && at.includes(value) : at === value;
};

/** site.yaml as written. */
const siteText = (content: string): string => {
  const file = join(content, SITE_NAME);
  return existsSync(file) ? readFileSync(file, "utf8") : "labels: {}\n";
};

/**
 * The words a value reads as in Settings: the site's own words for it, else an organization's
 * experience page title, else, for a slug such as `3d-printing`, the words a filter group of a
 * kind that takes it shows; else the value itself.
 */
const valueWords = (
  site: Site,
  list: string,
  value: string,
  takes: readonly LabelField[],
  pages: readonly PageDoc[],
): string => {
  const own = wordsOf(site, list, value);
  if (own !== value) return own;
  if (list === ORGS) {
    const title = pages.find((p) => p.kind === "experience" && basename(p.folder) === value)?.doc[
      "title"
    ];
    if (typeof title === "string" && title.trim()) return title.trim();
  }
  if (!value.includes("-")) return value;
  // A filter group's name needn't be its field's key (a talk's `kind` group filters its tags).
  const groups = takes.flatMap((f) => [...(site.filters.get(f.kind)?.values() ?? [])]);
  return groups.map((g) => g.values.words[value]).find(Boolean) ?? value;
};

/** Every list of labels with the pages that use each value. */
export const labelsIn = (content: string): Labels => {
  const text = siteText(content);
  const site = readSite(parseDocument(text).toJS());
  const fields = labelFields(site);
  const pages = pagesOf(content);
  const lists = [...site.labels.entries()]
    .filter(([list]) => !list.startsWith("media."))
    .map(([list, { values }]) => {
      const takes = fields.get(list) ?? [];
      const field = takes[0]?.label;
      const shown = values.map((value) => ({
        value,
        words: valueWords(site, list, value, takes, pages),
        pages: pages
          .filter((p) => takes.some((f) => f.kind === p.kind && holds(p, f, value)))
          .map((p) => p.address),
      }));
      return field === undefined ? { list, values: shown } : { list, field, values: shown };
    });
  return { lists, stamp: stampOf(text) };
};

/**
 * The filter groups a list's values may be in: every group of each kind that takes the list. A
 * group's name needn't be its field's key (a talk's `kind` group filters its tags), so a value is
 * changed in whichever of the kind's groups holds it.
 */
const filterValues = (site: Site, takes: readonly LabelField[]): string[][] =>
  [...new Set(takes.map((f) => f.kind))].flatMap((kind) =>
    [...(site.filters.get(kind)?.keys() ?? [])].map((group) => ["filters", kind, group, "values"]),
  );

/** A change to one list: a value added, renamed or merged into another, or taken out. */
export type LabelChange =
  | { readonly add: string }
  | { readonly from: string; readonly to: string }
  | { readonly drop: string };

/** A value of a list or map node changed: renamed to `to`, or taken out with none. */
const changeIn = (doc: Document, path: readonly string[], from: string, to?: string): void => {
  const node = doc.getIn(path, true);
  if (isSeq(node)) {
    const n = node.items.findIndex((i) => isScalar(i) && i.value === from);
    if (n < 0) return;
    if (to === undefined || node.items.some((i) => isScalar(i) && i.value === to))
      node.items.splice(n, 1);
    else node.items[n] = doc.createNode(to);
  } else if (isMap(node)) {
    const n = node.items.findIndex((p) => isScalar(p.key) && p.key.value === from);
    if (n < 0) return;
    const pair = node.items[n] as (typeof node.items)[number];
    if (to === undefined || node.has(to)) node.items.splice(n, 1);
    else pair.key = doc.createNode(to);
  }
};

/**
 * A value of a list or map node joined by another beside it, for the time a rename takes: both are
 * then the site's. One the node holds already is left as it is.
 */
const joinIn = (doc: Document, path: readonly string[], from: string, to: string): void => {
  const node = doc.getIn(path, true);
  if (isSeq(node)) {
    const n = node.items.findIndex((i) => isScalar(i) && i.value === from);
    if (n >= 0 && !node.items.some((i) => isScalar(i) && i.value === to))
      node.items.splice(n + 1, 0, doc.createNode(to));
  } else if (isMap(node)) {
    const words = node.get(from);
    if (words !== undefined && !node.has(to)) node.set(doc.createNode(to), words);
  }
};

/** Puts a file back as it was; one that can't be is left, the refusal that began it being told. */
const back = (file: string, text: string): void => {
  try {
    writeWhole(file, text);
  } catch {
    // Told by the refusal its caller throws.
  }
};

/**
 * Changes one list of labels over the version of site.yaml read as `stamp`, and for a rename or a
 * merge, every page and filter value that uses the old value. site.yaml holds both values until
 * every page has the new one, so a run cut short leaves each page naming a label the site has.
 *
 * @returns The lists as they are now, and how many pages changed.
 * @throws StaleError when site.yaml changed since it was read; InputError for a list or value
 *   site.yaml doesn't have, a value already there, or one still in use.
 */
export const changeLabel = (
  content: string,
  stamp: string,
  list: string,
  change: LabelChange,
): Labels & { readonly changed: number } => {
  const was = siteText(content);
  if (stampOf(was) !== stamp) throw new StaleError(`${SITE_NAME} changed since the panel read it`);
  const site = readSite(parseDocument(was).toJS());
  const values = site.labels.get(list)?.values;
  if (!values || list.startsWith("media."))
    throw new InputError(`${SITE_NAME} has no list ${list}`);
  const path = ["labels", ...list.split(".")];
  const doc = parseDocument(was);
  const takes = labelFields(site).get(list) ?? [];
  // The pages are read once, however many of the checks below look through them.
  let read: PageDoc[] | undefined;
  const pages = (): PageDoc[] => (read ??= pagesOf(content));
  const using = (value: string) =>
    pages().filter((p) => takes.some((f) => f.kind === p.kind && holds(p, f, value)));
  const edits: { page: PageDoc; edits: Edit[] }[] = [];
  /** site.yaml with the old value and the new, while a rename changes the pages. */
  const both = parseDocument(was);

  if ("add" in change) {
    const value = change.add.trim();
    if (!value) throw new InputError("a label needs words");
    if (values.includes(value)) throw new InputError(`${list} has ${value} already`);
    const node = doc.getIn(path, true);
    if (isMap(node)) node.set(doc.createNode(value), value);
    else if (isSeq(node)) node.items.push(doc.createNode(value));
  } else if ("drop" in change) {
    if (!values.includes(change.drop)) throw new InputError(`${list} has no ${change.drop}`);
    const used = using(change.drop).length;
    if (used) throw new InputError(`${change.drop} is on ${used} page${used === 1 ? "" : "s"}`);
    changeIn(doc, path, change.drop);
    for (const at of filterValues(site, takes)) changeIn(doc, at, change.drop);
  } else {
    const to = change.to.trim();
    if (!values.includes(change.from)) throw new InputError(`${list} has no ${change.from}`);
    if (!to || to === change.from) throw new InputError("give the label its new words");
    // Another page's org names a role by its folder, so that name stays as the folder is.
    if (
      list === ORGS &&
      pages().some((p) => p.kind === "experience" && basename(p.folder) === change.from)
    )
      throw new InputError(
        `${change.from} is the folder of a role on Experience, which other pages name it by`,
      );
    for (const at of [path, ...filterValues(site, takes)]) {
      changeIn(doc, at, change.from, to);
      joinIn(both, at, change.from, to);
    }
    for (const page of using(change.from)) {
      const own = takes.filter((f) => f.kind === page.kind && holds(page, f, change.from));
      edits.push({
        page,
        edits: own.map((f) => {
          const at = valueAt(page.doc, f.path);
          const value = Array.isArray(at)
            ? [...new Set(at.map((v) => (v === change.from ? to : v)))]
            : to;
          return { path: [...f.path], value };
        }),
      });
    }
  }
  // All or nothing: a write refused midway puts back every file written before it.
  // A change reaches here only for a list site.yaml has, so the file is there to put back.
  const siteFile = join(content, SITE_NAME);
  const done: PageDoc[] = [];
  let begun = false;
  try {
    if (edits.length) {
      writeSiteDoc(content, was, both);
      begun = true;
    }
    for (const { page, edits: e } of edits) {
      writePage(content, page.address, page.stamp, e);
      done.push(page);
    }
    writeSiteDoc(content, was, doc);
  } catch (error) {
    // Each file is put back by itself: one that can't be leaves the rest put back all the same,
    // and the first refusal is the one told. site.yaml only if a write of it went through.
    for (const page of done) back(page.file, page.text);
    if (begun) back(siteFile, was);
    throw error;
  }
  return { ...labelsIn(content), changed: edits.length };
};
