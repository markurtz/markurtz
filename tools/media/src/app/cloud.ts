// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's cloud jobs that aren't an album's own: an item's page, and the hosts' upkeep. Each is previewed first and run by its kept
 * preview (see `sync/keep.ts`), so what runs is what was shown.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { showItem } from "../catalog/list.ts";
import { checkHosts, cleanHosts, type Filled, fillRecords } from "../catalog/upkeep.ts";
import { InputError } from "../shared/job.ts";
import { type AppContext, checked } from "./server.ts";
import { keeperOf } from "./sync/keep.ts";

/** What a fill adds, as its preview lists it for the run to confirm: `<path> <note>`. */
export const filledOf = (f: Filled): string[] =>
  f.items.flatMap((i) => i.added.map((n) => `${i.path} ${n}`));

/** The API's cloud jobs, mounted beside the rest of it. */
export const cloudApiOf = (ctx: AppContext) => {
  const { preview } = keeperOf(ctx);
  return new Hono()
    .post(
      "/hosts/check",
      checked("json", z.strictObject({ path: z.string().optional() })),
      async (c) => {
        const { path } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Verify uploads of ${path ?? "every album"}`,
          (job) => checkHosts(path, { deleteStray: true }, job),
          (job, f) => checkHosts(path, { deleteStray: true }, { ...job, confirm: f.strays }),
        );
        return c.json({ ...head, check: found });
      },
    )
    .post("/hosts/clean", async (c) => {
      const { found, ...head } = await preview(
        c.req.raw.signal,
        "Delete old copies",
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
          `Repair site data of ${path ?? "every album"}`,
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
      return c.json({ item });
    });
};
