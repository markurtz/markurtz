// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's details, as the panel edits them: its title, place, date and cover, kept in
 * its folder's gallery.yaml (never in the repo) and carried up by its next Send. A preview link
 * shows it on the dev site as a client sees it.
 *
 * Its page is edited as rows, as a page of the site is (see layout.ts). Each edit writes gallery.yaml at once, changing only the keys it names, over the version the
 * panel read: a file changed since is refused, and the panel reads it again.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { Document, isMap } from "yaml";
import { z } from "zod";
import { openFacts, saveFacts } from "../../catalog/items.ts";
import { galleryOf } from "../../catalog/links.ts";
import { InputError } from "../../shared/job.ts";
import { GALLERY_YAML, gallerySchema } from "../../sync/gallery.ts";
import { isLong } from "../../sync/gallery-page.ts";
import { galleryFolder } from "../../app/page/drafts.ts";
import { type AppContext, checked } from "../../app/server.ts";
import { StaleError } from "../document.ts";
import { convertLayout, discardWaiting, fileStamp, readLayout, writeLayout } from "./layout.ts";

/** A key's path in gallery.yaml. */
const keyPath = z.array(z.union([z.string().min(1), z.number().int().min(0)])).min(1);

/** One change to a gallery's page, as the panel sends it: as a page's (see document.ts). */
const editSchema = z.strictObject({
  path: keyPath,
  value: z.unknown().optional(),
  insert: z.array(z.unknown()).min(1).optional(),
  moveTo: z.number().int().min(0).optional(),
  count: z.number().int().min(1).optional(),
});

/** The details of a gallery the panel edits, each optional in gallery.yaml. */
export const DETAILS = ["title", "place", "date", "cover"] as const;

/** A gallery's details as the panel reads them. */
export interface GalleryDetails {
  readonly gallery: string;
  /** Its folder, where gallery.yaml is; none when no folder is attached. */
  readonly folder?: string;
  /** Whether that folder is here now (its drive plugged in). */
  readonly here: boolean;
  /** The version read, for the next write. */
  readonly stamp: string;
  readonly title?: string;
  readonly place?: string;
  readonly date?: string;
  readonly cover?: string;
  /** Why gallery.yaml can't be read, if it can't. */
  readonly problem?: string;
}

/** What gallery.yaml's rules refuse, each by the key it is about. */
const issuesOf = (error: z.ZodError): string =>
  error.issues
    .map((issue) => `${issue.path.join(".") || GALLERY_YAML}: ${issue.message}`)
    .join("; ");

/** What is said of a gallery.yaml that holds a list or a word. */
const NOT_A_MAP = `${GALLERY_YAML} isn't a map of keys`;

/** Whether a value is a map of keys. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A gallery's details, from its folder's gallery.yaml. */
export const readDetails = (localFile: string, path: string): GalleryDetails => {
  const { path: album, id } = galleryOf(path);
  const folder = galleryFolder(localFile, album);
  if (folder === undefined) return { gallery: id, here: false, stamp: "none" };
  const here = existsSync(folder);
  const file = join(folder, GALLERY_YAML);
  const base = { gallery: id, folder, here, stamp: fileStamp(file) };
  if (!here || !existsSync(file)) return base;
  try {
    const value: unknown = openFacts(file).toJS();
    if (value !== null && value !== undefined && !isRecord(value))
      return { ...base, problem: NOT_A_MAP };
    // Only the details are read here: the page, in either form, is the Page screen's.
    const raw = (value ?? {}) as Record<string, unknown>;
    const read = gallerySchema
      .pick({ title: true, place: true, date: true, cover: true })
      .safeParse(
        Object.fromEntries(DETAILS.flatMap((k) => (raw[k] === undefined ? [] : [[k, raw[k]]]))),
      );
    if (!read.success) return { ...base, problem: issuesOf(read.error) };
    const facts = Object.fromEntries(
      DETAILS.flatMap((k) => (typeof read.data[k] === "string" ? [[k, read.data[k]]] : [])),
    );
    return { ...base, ...facts };
  } catch (error) {
    return { ...base, problem: (error as Error).message };
  }
};

/** A change to a gallery's details: a value to set, or empty to leave it out. */
const setSchema = z.strictObject(
  Object.fromEntries(DETAILS.map((k) => [k, z.string().optional()])) as Record<
    (typeof DETAILS)[number],
    z.ZodOptional<z.ZodString>
  >,
);

/** Thrown when gallery.yaml changed since it was read. */
export class Moved extends Error {}

/**
 * Writes a gallery's details into its folder's gallery.yaml, making the file when it has none.
 *
 * @throws InputError for a gallery with no folder here, or a value gallery.yaml refuses; Moved
 *   when the file changed since `stamp`.
 */
export const writeDetails = (
  localFile: string,
  path: string,
  stamp: string,
  set: z.infer<typeof setSchema>,
): GalleryDetails => {
  const now = readDetails(localFile, path);
  if (now.folder === undefined)
    throw new InputError("attach its folder first (Add pictures): its details live there");
  if (!now.here) throw new InputError(`${now.folder} isn't plugged in`);
  if (now.stamp !== stamp) throw new Moved("gallery.yaml changed since it was read");
  const file = join(now.folder, GALLERY_YAML);
  const was = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const doc = was === undefined ? new Document({}) : openFacts(file);
  // An empty file is an empty map; a list or a word is not one to set keys in.
  if (doc.contents === null) doc.contents = doc.createNode({});
  if (!isMap(doc.contents)) throw new InputError(`${NOT_A_MAP}: nothing was written`);
  for (const [key, value] of Object.entries(set)) {
    const text = value?.trim() ?? "";
    if (text) doc.set(key, text);
    else doc.delete(key);
  }
  // Each key set makes the document a map, an empty file's too. A page laid out the long way is
  // read as it is until it is converted, so only its details are checked here.
  const raw = doc.toJS() as Record<string, unknown>;
  const valid = isLong(raw)
    ? gallerySchema
        .pick({ title: true, place: true, date: true, cover: true })
        .safeParse(
          Object.fromEntries(DETAILS.flatMap((k) => (raw[k] === undefined ? [] : [[k, raw[k]]]))),
        )
    : gallerySchema.safeParse(raw);
  if (!valid.success) throw new InputError(issuesOf(valid.error));
  saveFacts(file, doc, was);
  return readDetails(localFile, path);
};

/** The routes, mounted beside the rest of the API. */
export const clientsApiOf = (ctx: AppContext) =>
  new Hono()
    .get("/clients/details", checked("query", z.object({ path: z.string().min(1) })), (c) =>
      c.json(readDetails(ctx.localFile, c.req.valid("query").path)),
    )
    .put(
      "/clients/details",
      checked(
        "json",
        z.strictObject({ path: z.string().min(1), stamp: z.string(), set: setSchema }),
      ),
      (c) => {
        const { path, stamp, set } = c.req.valid("json");
        try {
          return c.json(writeDetails(ctx.localFile, path, stamp, set));
        } catch (e) {
          if (e instanceof Moved) return c.json(readDetails(ctx.localFile, path), 409);
          throw e;
        }
      },
    )
    .get("/clients/layout", checked("query", z.object({ path: z.string().min(1) })), (c) =>
      c.json(readLayout(ctx.localFile, c.req.valid("query").path)),
    )
    .post(
      "/clients/layout/convert",
      checked("json", z.strictObject({ path: z.string().min(1), stamp: z.string() })),
      (c) => {
        const { path, stamp } = c.req.valid("json");
        try {
          return c.json(convertLayout(ctx.localFile, path, stamp));
        } catch (e) {
          if (e instanceof StaleError)
            return c.json({ error: e.message, layout: readLayout(ctx.localFile, path) }, 409);
          throw e;
        }
      },
    )
    .post(
      "/clients/layout/discard",
      checked("json", z.strictObject({ path: z.string().min(1) })),
      (c) => c.json(discardWaiting(ctx.localFile, c.req.valid("json").path)),
    )
    .put(
      "/clients/layout",
      checked(
        "json",
        z.strictObject({
          path: z.string().min(1),
          stamp: z.string(),
          edits: z.array(editSchema).min(1),
        }),
      ),
      (c) => {
        const { path, stamp, edits } = c.req.valid("json");
        try {
          return c.json(writeLayout(ctx.localFile, path, stamp, edits));
        } catch (e) {
          if (e instanceof StaleError)
            return c.json({ error: e.message, layout: readLayout(ctx.localFile, path) }, 409);
          throw e;
        }
      },
    );
