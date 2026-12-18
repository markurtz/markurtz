// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's cloud jobs that aren't an album's own: changing an item's files, removing files, an
 * item's page with its history, and the hosts' upkeep. Each is previewed first and run by its kept
 * preview (see `sync/keep.ts`), so what runs is what was shown.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { historyOf } from "../catalog/history.ts";
import { showItem } from "../catalog/list.ts";
import { type SetInput, setItem, TAG_MODES } from "../catalog/set.ts";
import { checkHosts, cleanHosts, type Filled, fillRecords } from "../catalog/upkeep.ts";
import { InputError } from "../shared/job.ts";
import { removeFiles } from "../sync/remove.ts";
import { type AppContext, checked } from "./server.ts";
import { keeperOf } from "./sync/keep.ts";

/** What a fill adds, as its preview lists it for the run to confirm: `<path> <note>`. */
export const filledOf = (f: Filled): string[] =>
  f.items.flatMap((i) => i.added.map((n) => `${i.path} ${n}`));

/** A change to an item as the page asks for it. */
const setSchema = z.strictObject({
  path: z.string(),
  set: z.strictObject({
    numbers: z.array(z.number().int().positive()).optional(),
    title: z.string().optional(),
    summary: z.string().optional(),
    cover: z.number().int().positive().optional(),
    order: z.string().optional(),
    caption: z.string().optional(),
    alt: z.string().optional(),
    tags: z.string().optional(),
    tagsMode: z.enum(TAG_MODES).optional(),
    name: z.string().optional(),
    select: z.string().optional(),
  }),
});

/** The API's cloud jobs, mounted beside the rest of it. */
export const cloudApiOf = (ctx: AppContext) => {
  const { preview } = keeperOf(ctx);
  return new Hono()
    .post("/items/set", checked("json", setSchema), async (c) => {
      const { path, set } = c.req.valid("json");
      const { found, ...head } = await preview(
        c.req.raw.signal,
        `Change ${path}`,
        async (job) => setItem(path, set as SetInput, job),
        async (job) => setItem(path, set as SetInput, job),
      );
      return c.json({ ...head, changed: found });
    })
    .post(
      "/items/remove-files",
      checked("json", z.strictObject({ path: z.string(), names: z.array(z.string()).min(1) })),
      async (c) => {
        const { path, names } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Remove ${names.length === 1 ? names[0] : `${names.length} files`} from ${path}`,
          (job) => removeFiles(path, names, job),
          (job, f) => {
            ctx.forgetGalleries?.();
            return removeFiles(path, names, { ...job, confirm: f.removed.map(String) });
          },
        );
        return c.json({ ...head, removed: found });
      },
    )
    .post(
      "/hosts/check",
      checked("json", z.strictObject({ path: z.string().optional() })),
      async (c) => {
        const { path } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Check ${path ?? "the host"}`,
          (job) => checkHosts(path, { deleteStray: true }, job),
          (job, f) => checkHosts(path, { deleteStray: true }, { ...job, confirm: f.strays }),
        );
        return c.json({ ...head, check: found });
      },
    )
    .post("/hosts/clean", async (c) => {
      const { found, ...head } = await preview(
        c.req.raw.signal,
        "Clean up the host",
        (job) => cleanHosts(job),
        (job, f) => cleanHosts({ ...job, confirm: f.old }),
      );
      return c.json({ ...head, cleaned: found });
    })
    .post(
      "/hosts/fill",
      checked("json", z.strictObject({ path: z.string().optional() })),
      async (c) => {
        const { path } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Fill in ${path ?? "every item"}`,
          (job) => fillRecords(path, job),
          (job, f) =>
            fillRecords(path, {
              ...job,
              confirm: filledOf(f),
            }),
        );
        return c.json({ ...head, filled: found });
      },
    )
    .get("/item", checked("query", z.object({ path: z.string() })), (c) => {
      const { path } = c.req.valid("query");
      let item: ReturnType<typeof showItem>;
      try {
        item = showItem(path);
      } catch (error) {
        throw error instanceof InputError
          ? error
          : new InputError(`${path} isn't an item: ${(error as Error).message}`);
      }
      return c.json({ item, history: historyOf({ path: item.path }) });
    });
};
