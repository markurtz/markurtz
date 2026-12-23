// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's routes, under /api/site: the page an address shows, every page for Search, and the
 * write-at-once edits. A write over a file that changed since the panel read it is refused with
 * 409 and the page as it is now, so the panel can show the clash and keep what was typed.
 *
 * @module
 */

import { type Context, Hono } from "hono";
import { z } from "zod";
import { checked } from "../app/server.ts";
import { pagesIn, readPage, StaleError, writePage } from "./document.ts";
import {
  deleteEntry,
  deletePlan,
  duplicateEntry,
  duplicateRow,
  lifeOf,
  newEntry,
  newForm,
  PlanChangedError,
  renameEntry,
  renamePlan,
} from "./life.ts";

/** What the routes need. */
export interface SiteContext {
  /** The site's content folder. */
  readonly content: string;
}

/** An address on the site. */
const siteAddress = z.string().min(1);

/** A plan's answer: the plan, or 409 with the plan as it is now when a file changed since. */
const carriedOut = <T>(c: Context, run: () => T): Response => {
  try {
    return c.json(run() as object);
  } catch (error) {
    if (!(error instanceof PlanChangedError)) throw error;
    return c.json({ error: error.message, plan: error.plan as object }, 409);
  }
};

/** A key's path in a page document. */
const keyPath = z.array(z.union([z.string().min(1), z.number().int().min(0)])).min(1);

export const siteApiOf = (ctx: SiteContext) =>
  new Hono()
    .get("/page", checked("query", z.object({ address: z.string().min(1) })), (c) =>
      c.json(readPage(ctx.content, c.req.valid("query").address)),
    )
    .get("/pages", (c) => c.json(pagesIn(ctx.content)))
    .get("/life", checked("query", z.object({ address: siteAddress })), (c) =>
      c.json(lifeOf(ctx.content, c.req.valid("query").address)),
    )
    .get("/new", checked("query", z.object({ kind: z.string().min(1) })), (c) =>
      c.json(newForm(ctx.content, c.req.valid("query").kind)),
    )
    .post(
      "/new",
      checked(
        "json",
        z.strictObject({
          kind: z.string().min(1),
          title: z.string(),
          slug: z.string().min(1).optional(),
          facts: z.record(z.string(), z.unknown()).optional(),
        }),
      ),
      (c) => c.json(newEntry(ctx.content, c.req.valid("json"))),
    )
    .post(
      "/duplicate",
      checked(
        "json",
        z.strictObject({
          address: siteAddress,
          title: z.string(),
          slug: z.string().min(1).optional(),
        }),
      ),
      (c) => {
        const { address: at, title, slug } = c.req.valid("json");
        return c.json(duplicateEntry(ctx.content, at, title, slug));
      },
    )
    .get(
      "/rename",
      checked("query", z.object({ address: siteAddress, slug: z.string().min(1) })),
      (c) => {
        const { address: at, slug } = c.req.valid("query");
        return c.json(renamePlan(ctx.content, at, slug));
      },
    )
    .post(
      "/rename",
      checked(
        "json",
        z.strictObject({ address: siteAddress, slug: z.string().min(1), stamp: z.string().min(1) }),
      ),
      (c) => {
        const { address: at, slug, stamp } = c.req.valid("json");
        return carriedOut(c, () => renameEntry(ctx.content, at, slug, stamp));
      },
    )
    .get("/delete", checked("query", z.object({ address: siteAddress })), (c) =>
      c.json(deletePlan(ctx.content, c.req.valid("query").address)),
    )
    .post(
      "/delete",
      checked("json", z.strictObject({ address: siteAddress, stamp: z.string().min(1) })),
      (c) => {
        const { address: at, stamp } = c.req.valid("json");
        return carriedOut(c, () => deleteEntry(ctx.content, at, stamp));
      },
    )
    .post(
      "/row/duplicate",
      checked(
        "json",
        z.strictObject({
          address: siteAddress,
          stamp: z.string().min(1),
          row: z.number().int().min(0),
        }),
      ),
      (c) => {
        const { address: at, stamp, row } = c.req.valid("json");
        try {
          return c.json(duplicateRow(ctx.content, at, stamp, row));
        } catch (error) {
          if (!(error instanceof StaleError)) throw error;
          return c.json({ error: error.message, page: readPage(ctx.content, at) }, 409);
        }
      },
    )
    .put(
      "/page",
      checked(
        "json",
        z.strictObject({
          address: z.string().min(1),
          stamp: z.string().min(1),
          edits: z.array(z.strictObject({ path: keyPath, value: z.unknown().optional() })).min(1),
        }),
      ),
      (c) => {
        const { address, stamp, edits } = c.req.valid("json");
        try {
          return c.json(writePage(ctx.content, address, stamp, edits));
        } catch (error) {
          if (!(error instanceof StaleError)) throw error;
          return c.json({ error: error.message, page: readPage(ctx.content, address) }, 409);
        }
      },
    );
