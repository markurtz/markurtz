// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's details, as the panel edits them: its title, place, date and cover, kept in
 * its folder's gallery.yaml (never in the repo) and carried up by its next Send. A preview link
 * shows it on the dev site as a client sees it.
 *
 * Each edit writes gallery.yaml at once, changing only the keys it names, over the version the
 * panel read: a file changed since is refused, and the panel reads it again.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { Document } from "yaml";
import { z } from "zod";
import { openFacts, saveFacts } from "../../catalog/items.ts";
import { galleryOf } from "../../catalog/links.ts";
import { InputError } from "../../shared/job.ts";
import { GALLERY_YAML, gallerySchema } from "../../sync/gallery.ts";
import { galleryFolder } from "../../app/page/routes.ts";
import { type AppContext, checked } from "../../app/server.ts";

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

/** A file's version: its text's hash, or `none` for no file. */
const stampOf = (file: string): string =>
  existsSync(file)
    ? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16)
    : "none";

/** What gallery.yaml's rules refuse, each by the key it is about. */
const issuesOf = (error: z.ZodError): string =>
  error.issues
    .map((issue) => `${issue.path.join(".") || GALLERY_YAML}: ${issue.message}`)
    .join("; ");

/** A gallery's details, from its folder's gallery.yaml. */
export const readDetails = (localFile: string, path: string): GalleryDetails => {
  const { path: album, id } = galleryOf(path);
  const folder = galleryFolder(localFile, album);
  if (folder === undefined) return { gallery: id, here: false, stamp: "none" };
  const here = existsSync(folder);
  const file = join(folder, GALLERY_YAML);
  const base = { gallery: id, folder, here, stamp: stampOf(file) };
  if (!here || !existsSync(file)) return base;
  try {
    const value: unknown = openFacts(file).toJS();
    const read = gallerySchema
      .partial()
      .passthrough()
      .safeParse(value ?? {});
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
  for (const [key, value] of Object.entries(set)) {
    const text = value?.trim() ?? "";
    if (text) doc.set(key, text);
    else doc.delete(key);
  }
  // Each key set makes the document a map, an empty file's too.
  const checked = gallerySchema.safeParse(doc.toJS());
  if (!checked.success) throw new InputError(issuesOf(checked.error));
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
    );
