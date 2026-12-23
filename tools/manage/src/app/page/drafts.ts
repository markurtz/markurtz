// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's layout edits made in the media window, before galleries took the page
 * format's short form: they wait in `pages.json` beside the local settings (git-ignored with
 * them), by album, until the gallery's layout is converted, which lays them over it.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
import { writeWhole } from "../../shared/yaml.ts";
import type { PageDraft } from "./edits.ts";
import { readLocal } from "../albums/local.ts";
import { galleryFolderIn } from "./file.ts";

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

/** The folder a client gallery's gallery.yaml sits in, as {@link galleryFolderIn} picks it. */
export const galleryFolder = (localFile: string, album: string): string | undefined =>
  galleryFolderIn(readLocal(localFile).albums[album]);
