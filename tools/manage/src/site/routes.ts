// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's routes, under /api/site: the page an address shows, every page for Search, and the
 * write-at-once edits. A write over a file that changed since the panel read it is refused with
 * 409 and the page as it is now, so the panel can show the clash and keep what was typed.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { checked } from "../app/server.ts";
import { pagesIn, readPage, StaleError, writePage } from "./document.ts";

/** What the routes need. */
export interface SiteContext {
  /** The site's content folder. */
  readonly content: string;
}

/** A key's path in a page document. */
const keyPath = z.array(z.union([z.string().min(1), z.number().int().min(0)])).min(1);

export const siteApiOf = (ctx: SiteContext) =>
  new Hono()
    .get("/page", checked("query", z.object({ address: z.string().min(1) })), (c) =>
      c.json(readPage(ctx.content, c.req.valid("query").address)),
    )
    .get("/pages", (c) => c.json(pagesIn(ctx.content)))
    .put(
      "/page",
      checked(
        "json",
        z.strictObject({
          address: z.string().min(1),
          stamp: z.string().min(1),
          edits: z
            .array(
              z.strictObject({
                path: keyPath,
                value: z.unknown().optional(),
                insert: z.array(z.unknown()).min(1).optional(),
                moveTo: z.number().int().min(0).optional(),
                count: z.number().int().min(1).optional(),
              }),
            )
            .min(1),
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
