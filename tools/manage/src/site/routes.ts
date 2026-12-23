// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's routes, under /api/site: the page an address shows, every page for Search, the
 * write-at-once edits, and the files beside them (site.yaml's settings and labels, a page's
 * Cooklang). A write over a file that changed since the panel read it is refused with
 * 409 and the page as it is now, so the panel can show the clash and keep what was typed.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { checked } from "../app/server.ts";
import { readCook, writeCook } from "./cook.ts";
import { changeLabel, labelsIn } from "./labels.ts";
import { writeSettings } from "./settings.ts";
import { pagesIn, readPage, siteFileIn, StaleError, writePage } from "./document.ts";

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
    .get("/settings", (c) => c.json(siteFileIn(ctx.content)))
    .put(
      "/settings",
      checked(
        "json",
        z.strictObject({
          stamp: z.string().min(1),
          edits: z.array(z.strictObject({ path: keyPath, value: z.unknown().optional() })).min(1),
        }),
      ),
      (c) => {
        const { stamp, edits } = c.req.valid("json");
        try {
          return c.json(writeSettings(ctx.content, stamp, edits));
        } catch (error) {
          if (!(error instanceof StaleError)) throw error;
          return c.json({ error: error.message, settings: siteFileIn(ctx.content) }, 409);
        }
      },
    )
    .get("/labels", (c) => c.json(labelsIn(ctx.content)))
    .put(
      "/labels",
      checked(
        "json",
        z.strictObject({
          stamp: z.string().min(1),
          list: z.string().min(1),
          change: z.union([
            z.strictObject({ add: z.string().max(200) }),
            z.strictObject({ from: z.string().min(1), to: z.string().max(200) }),
            z.strictObject({ drop: z.string().min(1) }),
          ]),
        }),
      ),
      (c) => {
        const { stamp, list, change } = c.req.valid("json");
        try {
          return c.json(changeLabel(ctx.content, stamp, list, change));
        } catch (error) {
          if (!(error instanceof StaleError)) throw error;
          return c.json({ error: error.message, labels: labelsIn(ctx.content) }, 409);
        }
      },
    )
    .get("/cook", checked("query", z.object({ address: z.string().min(1) })), (c) =>
      c.json(readCook(ctx.content, c.req.valid("query").address)),
    )
    .put(
      "/cook",
      checked(
        "json",
        z.strictObject({
          address: z.string().min(1),
          stamp: z.string().min(1),
          text: z.string().max(200_000),
        }),
      ),
      (c) => {
        const { address, stamp, text } = c.req.valid("json");
        try {
          return c.json(writeCook(ctx.content, address, stamp, text));
        } catch (error) {
          if (!(error instanceof StaleError)) throw error;
          return c.json({ error: error.message, cook: readCook(ctx.content, address) }, 409);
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
