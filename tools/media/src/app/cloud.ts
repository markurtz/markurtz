// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's cloud: sending folders to their items and client galleries, making and changing
 * items, removing files and whole items, client links, and the hosts' upkeep.
 *
 * Every job that changes something is previewed first, as its own dry run. The preview stays on
 * the server under an id, and the page sends back only that id (and, to delete a whole item, its
 * page path as typed), so what runs is what was shown: a job whose files, records or host changed
 * since refuses. Deletes pass the preview's own list as the job's `confirm`. A preview runs once,
 * on the host it looked at (dev or production), whatever the switch says by then.
 *
 * Sends change records in this repo, never git: the page lists the records awaiting a deploy
 * until the app is started again.
 *
 * @module
 */

import { isDeepStrictEqual } from "node:util";
import { Hono } from "hono";
import { z } from "zod";
import { historyOf } from "../catalog/history.ts";
import { linkGallery, listLinks, revokeLink } from "../catalog/links.ts";
import { showItem } from "../catalog/list.ts";
import { NEW_KINDS, newItem, type NewInput } from "../catalog/new.ts";
import { removeItem } from "../catalog/remove.ts";
import { type SetInput, setItem, switchItem, TAG_MODES } from "../catalog/set.ts";
import { checkHosts, cleanHosts, type Filled, fillRecords } from "../catalog/upkeep.ts";
import { InputError, type Job } from "../shared/job.ts";
import type { GalleryPlan, GalleryResult } from "../sync/gallery.ts";
import { removeFiles } from "../sync/remove.ts";
import {
  checkSettings,
  readSettings,
  SETTINGS_FILE,
  settingsFor,
  writeSettings,
} from "../sync/settings.ts";
import {
  type ItemPlan,
  type ItemResult,
  planSync,
  sendSync,
  type SyncInput,
  type SyncPlan,
} from "../sync/send.ts";
import { KEEP_PREVIEWS } from "./edits.ts";
import { type AppContext, checked, inLibrary } from "./server.ts";

/** A preview the server keeps until it runs: its title, and the job that runs it. */
interface Kept {
  readonly title: string;
  /** Whether it looked at the dev host: it runs there too. */
  readonly dev: boolean;
  /** The page path a person must type to run it, for deleting a whole item. */
  readonly typed?: string;
  readonly run: (job: Job) => Promise<unknown>;
}

/** One item's part of a sync, as the page shows it: what it does, without what sending needs. */
const itemView = (p: ItemPlan) => ({
  kind: p.kind,
  path: p.path,
  folder: p.folder,
  ...(p.makes ? { makes: p.makes.path } : {}),
  rule: p.rule,
  steps: p.steps,
  counts: p.counts,
  leftOut: p.leftOut,
  notPassing: p.notPassing,
  kept: p.kept,
  gaps: p.gaps,
  unreleased: p.unreleased,
  newTags: p.newTags,
  newGear: p.newGear,
  albumFacts: p.albumFacts,
  ...(p.blocked ? { blocked: p.blocked } : {}),
});

/** One client gallery's part of a sync, as the page shows it. */
const galleryView = (p: GalleryPlan) => ({
  kind: p.kind,
  path: p.path,
  folder: p.folder,
  host: p.host,
  dev: p.dev,
  rule: p.rule,
  steps: p.steps,
  counts: p.counts,
  kept: p.kept,
  details: p.details,
  zip: p.zip,
  todo: p.todo,
});

/** A sync's preview as the page shows it. */
export const syncView = (plan: SyncPlan) => ({
  host: plan.host,
  items: plan.items.map((p) => (p.kind === "item" ? itemView(p) : galleryView(p))),
});

/** A sync's preview as the page sees it. */
export type SyncView = ReturnType<typeof syncView>;

/** What a send did, as the page shows it: each item's and gallery's counts. */
export type Sent = readonly (ItemResult | GalleryResult)[];

/** What a fill adds, as its preview lists it for the run to confirm: `<path> <note>`. */
export const filledOf = (f: Filled): string[] =>
  f.items.flatMap((i) => i.added.map((n) => `${i.path} ${n}`));

/** A sync as the page asks for it. */
const syncSchema = z.strictObject({
  paths: z.array(z.string()).min(1),
  to: z.string().optional(),
  select: z.string().optional(),
  tagsMode: z.enum(TAG_MODES).optional(),
  allowGaps: z.boolean().optional(),
});

/** A new item as the page asks for it. */
const newSchema = z.strictObject({
  kind: z.enum(NEW_KINDS as [string, ...string[]]),
  name: z.string().optional(),
  from: z.string().optional(),
  title: z.string().optional(),
  tags: z.array(z.string()).optional(),
  draft: z.boolean().optional(),
});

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
  const kept = new Map<string, Kept>();
  /** Records a send changed this launch: on the site once they are committed and deployed. */
  const awaiting = new Set<string>();
  let next = 0;
  const keep = (preview: Kept): string => {
    next += 1;
    const id = `c${next}`;
    kept.set(id, preview);
    for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP_PREVIEWS)))
      kept.delete(old);
    return id;
  };

  /**
   * Previews a job as its dry run, and keeps the job that runs it.
   *
   * @param look The job, run with `dryRun`.
   * @param run The job for real, given what its preview found.
   */
  const preview = async <P>(
    signal: AbortSignal,
    title: string,
    look: (job: Job) => Promise<P>,
    run: (job: Job, found: P) => Promise<unknown>,
    typed?: string,
  ) => {
    let dev = false;
    const found = await ctx.jobs.run(
      `Previewing: ${title}`,
      (job) => {
        dev = job.dev === true;
        return look({ ...job, dryRun: true });
      },
      signal,
    );
    const id = keep({
      title,
      dev,
      run: (job) => run({ ...job, dev }, found),
      ...(typed === undefined ? {} : { typed }),
    });
    return { id, title, dev, found };
  };

  return new Hono()
    .post("/sync/preview", checked("json", syncSchema), async (c) => {
      const { paths, ...input } = c.req.valid("json");
      const own = paths.map((p) => inLibrary(p, ctx.envFile));
      const title = `Send ${own.length === 1 ? own[0] : `${own.length} folders`}`;
      const { id, dev, found } = await preview(
        c.req.raw.signal,
        title,
        (job) => planSync(own, input as SyncInput, job),
        async (job, plan) => {
          const sent = await sendSync(plan, job);
          ctx.forgetGalleries?.();
          // Only records that changed wait on a deploy; galleries are live once sent.
          for (const [i, p] of plan.items.entries())
            if (p.kind === "item" && sent[i]?.written === true) awaiting.add(p.path);
          for (const folder of new Set(plan.items.map((p) => p.folder)))
            ctx.jobs.tell({ type: "changed", folder });
          return sent;
        },
      );
      return c.json({ id, title, dev, plan: syncView(found) });
    })
    .post("/items/new", checked("json", newSchema), async (c) => {
      const input = c.req.valid("json") as NewInput;
      const asked =
        input.from === undefined ? input : { ...input, from: inLibrary(input.from, ctx.envFile) };
      const { found, ...head } = await preview(
        c.req.raw.signal,
        `New ${input.kind}${input.title ? `: ${input.title}` : ""}`,
        (job) => newItem(asked, job),
        (job) => newItem(asked, job),
      );
      return c.json({ ...head, made: found });
    })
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
      "/items/switch",
      checked(
        "json",
        z.strictObject({
          path: z.string(),
          draft: z.boolean(),
          numbers: z.array(z.number().int().positive()).optional(),
        }),
      ),
      async (c) => {
        const { path, draft, numbers = [] } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `${draft ? "Make a draft of" : "Put live"} ${path}`,
          async (job) => switchItem(path, draft, numbers, job),
          async (job) => switchItem(path, draft, numbers, job),
        );
        return c.json({ ...head, changed: found });
      },
    )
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
    .post("/items/remove", checked("json", z.strictObject({ path: z.string() })), async (c) => {
      const { path } = c.req.valid("json");
      const { found, ...head } = await preview(
        c.req.raw.signal,
        `Delete ${path}`,
        (job) => removeItem(path, job),
        (job, f) => {
          ctx.forgetGalleries?.();
          return removeItem(path, { ...job, confirm: [f.path] });
        },
        path,
      );
      return c.json({ ...head, removed: found });
    })
    .post(
      "/links/new",
      checked(
        "json",
        z.strictObject({
          path: z.string(),
          download: z.boolean().optional(),
          days: z.number().int().positive().optional(),
          note: z.string().optional(),
        }),
      ),
      async (c) => {
        const { path, ...asked } = c.req.valid("json");
        const opts = asked as Parameters<typeof linkGallery>[1];
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `New link to ${path}`,
          (job) => linkGallery(path, opts, job),
          (job) => linkGallery(path, opts, job),
        );
        return c.json({ ...head, link: found });
      },
    )
    .post(
      "/links/revoke",
      checked("json", z.strictObject({ path: z.string(), id: z.string() })),
      async (c) => {
        const { path, id: link } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Revoke a link to ${path}`,
          // The look finds the link in the gallery's ledger, so a revoke can't miss.
          async (job) => {
            const row = (await listLinks(path, job)).find((l) => l.id === link);
            if (!row) throw new InputError(`${path} has no link ${link}`);
            revokeLink(link, job);
            return row;
          },
          async (job) => revokeLink(link, job),
        );
        return c.json({ ...head, link: found });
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
    .post(
      "/cloud/:id/run",
      checked("json", z.strictObject({ typed: z.string().optional() })),
      async (c) => {
        const id = c.req.param("id");
        const job = kept.get(id);
        if (!job) throw new InputError("that preview is gone: preview it again");
        if (job.typed !== undefined && c.req.valid("json").typed !== job.typed)
          throw new InputError(`type ${job.typed} to delete it`);
        // Taken out first, so a second click can't run it twice; back if it fails.
        kept.delete(id);
        try {
          return c.json({ title: job.title, done: await ctx.jobs.run(job.title, job.run) });
        } catch (error) {
          kept.set(id, job);
          throw error;
        }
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
    })
    .get("/links", checked("query", z.object({ path: z.string().optional() })), async (c) =>
      c.json(
        await ctx.jobs.run("Reading links", (job) => listLinks(c.req.valid("query").path, job)),
      ),
    )
    .get("/items/kinds", (c) => c.json(NEW_KINDS))
    .get("/folders/settings", checked("query", z.object({ folder: z.string() })), (c) => {
      const folder = inLibrary(c.req.valid("query").folder, ctx.envFile);
      return c.json({
        own: readSettings(folder) ?? null,
        covering: settingsFor(folder) ?? null,
      });
    })
    .post(
      "/folders/settings",
      checked(
        "json",
        z.strictObject({
          folder: z.string(),
          to: z.array(z.strictObject({ item: z.string(), select: z.string().optional() })),
          skip: z.array(z.string()).optional(),
        }),
      ),
      async (c) => {
        const { folder: asked, to, skip } = c.req.valid("json");
        const folder = inLibrary(asked, ctx.envFile);
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Settings for ${folder}`,
          // Its skip list stays as it is unless one is given.
          async () => ({
            before: readSettings(folder) ?? null,
            after: checkSettings({ to, skip: skip ?? readSettings(folder)?.skip ?? [] }),
          }),
          async (_job, f) => {
            if (!isDeepStrictEqual(readSettings(folder) ?? null, f.before))
              throw new InputError(
                `${folder}'s ${SETTINGS_FILE} changed since the preview: look again`,
              );
            writeSettings(folder, f.after);
            ctx.jobs.tell({ type: "changed", folder });
            return f.after;
          },
        );
        return c.json({ ...head, settings: found });
      },
    )
    .get("/awaiting", (c) => c.json([...awaiting].toSorted()));
};
