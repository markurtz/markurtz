// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An album's page document, read into the layout the site draws from it: a site page's page.yaml,
 * or a client gallery's gallery.yaml, so a Sync can refuse to take away a picture the page names.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { kindSchema, type Kind } from "@markurtz/content/kinds";
import { problemsOf, readPage as readShort } from "@markurtz/content/short";
import { hasCovers, PAGE_NAME } from "@markurtz/media-contract/records";
import { itemFileOf, openFacts, pageKindOf } from "../../catalog/items.ts";
import { labelChecks } from "../../catalog/labels.ts";
import { itemOf } from "../../catalog/records.ts";
import { folderTitle } from "../../catalog/new.ts";
import { GALLERY_YAML } from "../../sync/gallery.ts";
import { layoutOf } from "../../sync/gallery-page.ts";
import { siteDir } from "../../shared/site.ts";
import { EMPTY, type Editable } from "./edits.ts";

/** An album's page as it is read. */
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
  const read = layoutOf(value);
  if (read.problems) return { ...empty, stamp: "none", head, problems: [...read.problems] };
  const { top, intro, flow, sections, blocks } = read.layout;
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
  const checked = kindSchema(kind, labelChecks()).safeParse(read.page);
  const problems = problemsOf(read, checked.success ? [] : checked.error.issues);
  return checked.success && problems.length === 0
    ? { ok: true, page: checked.data as unknown as Checked }
    : { ok: false, problems };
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
