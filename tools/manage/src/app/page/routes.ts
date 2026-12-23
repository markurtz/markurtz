// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The routes of a client gallery's layout edits: its page document as it is, with the edits
 * waiting for it, and discarding them. They live in `pages.json` beside the local settings (git-ignored with them),
 * by album, until a Sync writes them into the page or Mark discards them.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import {
  atSchema,
  blockSchema,
  idSchema,
  itemRefSchema,
  LAYOUTS,
  LOOKS,
  placesSchema,
  ruleSchema,
  sectionSchema,
  widthSchema,
} from "@markurtz/content/schema";
import { InputError } from "../../shared/job.ts";
import { writeWhole } from "../albums/local.ts";
import { type AppContext, checked } from "../server.ts";
import type { PageDraft } from "./edits.ts";
import { readLocal } from "../albums/local.ts";
import { galleryFolderIn, type PageRead, readPage } from "./file.ts";

const title = z.string().min(1);
const text = z.string().trim().min(1);

/** One edit, as the page sends it. */
const editSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("top"),
    title,
    layout: z.enum(LAYOUTS).nullable().optional(),
    covers: z.array(itemRefSchema).min(1).nullable().optional(),
  }),
  z.strictObject({ op: z.literal("intro"), title, text: text.nullable() }),
  z.strictObject({
    op: z.literal("add-section"),
    title,
    section: sectionSchema,
    index: z.number().int().min(0).optional(),
  }),
  z.strictObject({
    op: z.literal("section"),
    title,
    id: idSchema,
    set: z.strictObject({
      title: text.nullable().optional(),
      text: text.nullable().optional(),
      rule: ruleSchema.nullable().optional(),
    }),
  }),
  z.strictObject({
    op: z.literal("move-section"),
    title,
    id: idSchema,
    index: z.number().int().min(0),
  }),
  z.strictObject({ op: z.literal("remove-section"), title, id: idSchema }),
  z.strictObject({
    op: z.literal("add-block"),
    title,
    block: blockSchema,
    index: z.number().int().min(0).optional(),
  }),
  z.strictObject({
    op: z.literal("move-block"),
    title,
    id: idSchema,
    index: z.number().int().min(0),
  }),
  z.strictObject({
    op: z.literal("block"),
    title,
    id: idSchema,
    set: z.strictObject({
      width: widthSchema.nullable().optional(),
      at: atSchema.nullable().optional(),
      text: text.optional(),
      places: placesSchema.optional(),
      look: z.enum(LOOKS).optional(),
    }),
  }),
  z.strictObject({ op: z.literal("remove-block"), title, id: idSchema }),
]);

/** An album's waiting edits. */
export const draftSchema = z.strictObject({
  base: z.string().min(1),
  edits: z.array(editSchema).min(1),
});

/** A draft as the route takes it: a PageDraft, whose lists the schema reads as writable. */
export type DraftBody = z.infer<typeof draftSchema>;

/** Every album's waiting edits, by album. */
const draftsSchema = z.record(z.string(), draftSchema);

/** Where the waiting page edits are kept: beside the local settings. */
export const draftsFile = (localFile: string): string => join(dirname(localFile), "pages.json");

/**
 * Every album's waiting page edits; none when nothing was kept yet.
 *
 * @throws InputError when the file isn't right, naming it.
 */
export const readDrafts = (localFile: string): Record<string, PageDraft> => {
  const file = draftsFile(localFile);
  if (!existsSync(file)) return {};
  try {
    return draftsSchema.parse(JSON.parse(readFileSync(file, "utf8"))) as Record<string, PageDraft>;
  } catch (error) {
    throw new InputError(`${file}: ${(error as Error).message}`);
  }
};

/** Keeps an album's waiting page edits, or with none forgets them. */
export const keepDraft = (localFile: string, album: string, draft: PageDraft | null): void => {
  const { [album]: _was, ...rest } = readDrafts(localFile);
  const all = draft ? { ...rest, [album]: draft } : rest;
  writeWhole(draftsFile(localFile), `${JSON.stringify(all, undefined, 2)}\n`);
};

/** An album's page and the edits waiting for it. */
export interface PageState {
  readonly page: PageRead;
  readonly draft?: PageDraft;
}

/** The folder a client gallery's gallery.yaml sits in, as {@link galleryFolderIn} picks it. */
export const galleryFolder = (localFile: string, album: string): string | undefined =>
  galleryFolderIn(readLocal(localFile).albums[album]);

/** The routes, by themselves, so the page's client knows their types. */
export const pageApiOf = (ctx: AppContext) => {
  const read = (album: string): PageRead => readPage(album, galleryFolder(ctx.localFile, album));
  return new Hono()
    .get("/page", checked("query", z.object({ id: z.string().min(1) })), (c) => {
      const album = c.req.valid("query").id;
      const draft = readDrafts(ctx.localFile)[album];
      return c.json<PageState>({ page: read(album), ...(draft ? { draft } : {}) });
    })
    .put(
      "/page/draft",
      checked("json", z.strictObject({ album: z.string().min(1), draft: draftSchema.nullable() })),
      (c) => {
        const { album, draft } = c.req.valid("json");
        // A site page is written by the Site manager's panel as it is edited; only a client
        // gallery's layout waits here for its Sync.
        if (draft && !album.startsWith("studio/clients/"))
          throw new InputError(`${album} is laid out in the Site manager's panel, on its page`);
        if (draft && read(album).kind === "none")
          throw new InputError(`${album} has no page to lay out`);
        keepDraft(ctx.localFile, album, draft as PageDraft | null);
        return c.json<PageState>({
          page: read(album),
          ...(draft ? { draft: draft as PageDraft } : {}),
        });
      },
    );
};
