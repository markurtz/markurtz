// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The collected changes' routes: read them, and keep them whole. They live in `changes.json`
 * beside the local settings file (git-ignored with it), written whole or not at all. Each read
 * gives a stamp of the file, and a write made from an older stamp is refused, so two windows never
 * write over each other: the page reads again, merges, and writes once more.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { InputError } from "../../shared/job.ts";
import { writeWhole } from "../albums/local.ts";
import { type AppContext, checked } from "../server.ts";
import { type Collected, NOTHING, STALE, type Stamped } from "./types.ts";

/** A fact's value: text, tags, or none. */
const value = z.union([z.string(), z.array(z.string())]).optional();

/** A picture as a change names it. */
const ref = z.strictObject({
  files: z.array(z.string()),
  cloud: z.strictObject({ album: z.string(), entry: z.string() }).optional(),
  fingerprint: z.string().optional(),
});

/** One collected change. */
const change = z.strictObject({
  id: z.string().min(1),
  title: z.string(),
  set: z.record(z.string(), value),
  add: z.array(z.string()),
  remove: z.array(z.string()),
  targets: z.array(z.strictObject({ ref, was: z.record(z.string(), value) })),
  source: z.enum(["edit", "suggestion"]),
  reason: z.string().optional(),
  album: z.string().optional(),
});

/** Everything kept. */
export const collectedSchema = z.strictObject({
  changes: z.array(change),
  verdicts: z.record(z.string(), z.enum(["accepted", "checked"])),
  kept: z.array(
    z.strictObject({
      ref,
      fact: z.string().min(1),
      source: z.enum(["suggested", "saved"]),
      reason: z.string().optional(),
    }),
  ),
});

/** A stamp of the file as it is now; `none` before it exists. */
export const changesStamp = (file: string): string =>
  existsSync(file)
    ? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16)
    : "none";

/** Where the collected changes are kept: beside the local settings. */
export const changesFile = (localFile: string): string => join(dirname(localFile), "changes.json");

/**
 * The collected changes; none when nothing was kept yet.
 *
 * @throws InputError when the file isn't right, naming it.
 */
export const readChanges = (file: string): Collected => {
  if (!existsSync(file)) return NOTHING;
  try {
    return collectedSchema.parse(JSON.parse(readFileSync(file, "utf8"))) as Collected;
  } catch (error) {
    throw new InputError(`${file}: ${(error as Error).message}`);
  }
};

/** The routes, by themselves, so the page's client knows their types. */
export const changesApiOf = (ctx: AppContext) =>
  new Hono()
    .get("/changes", (c) => {
      const file = changesFile(ctx.localFile);
      return c.json<Stamped>({ ...readChanges(file), stamp: changesStamp(file) });
    })
    .put("/changes", checked("json", collectedSchema.extend({ stamp: z.string() })), (c) => {
      const { stamp, ...collected } = c.req.valid("json") as Stamped;
      const file = changesFile(ctx.localFile);
      if (stamp !== changesStamp(file)) throw new InputError(`${STALE}: read them again`);
      writeWhole(file, `${JSON.stringify(collected, undefined, 2)}\n`);
      return c.json<Stamped>({ ...collected, stamp: changesStamp(file) });
    });
