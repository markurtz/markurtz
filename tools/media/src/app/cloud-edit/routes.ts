// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The routes for editing what only the cloud has, and each album's history.
 *
 * Like every write, a cloud edit is previewed first and kept on the server under an id; the page
 * sends back only that id, so what runs is what was shown. Facts go through {@link planCloud};
 * the cover, the order, live or draft and removing go through the catalog's own jobs, each as its
 * dry run first. A cloud edit goes in the album's history with what puts it back, and waits to
 * be written back into the picture's own files once its folder is here.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { setItem, switchItem } from "../../catalog/set.ts";
import { InputError, type Job } from "../../shared/job.ts";
import { removeFiles } from "../../sync/remove.ts";
import { REPORT_FILE } from "../albums/migrate.ts";
import type { Change } from "../albums/types.ts";
import { KEEP_PREVIEWS } from "../edits.ts";
import { type LogEntry, logTo, markUndone, readHistory, undoable } from "../history/log.ts";
import { type AppContext, checked } from "../server.ts";
import { type CloudPlan, placeFromEnv, planCloud, writeCloud } from "./edit.ts";
import { addWaiting, dropWaiting, readWaiting, waitingOf } from "./waiting.ts";

/** A fact's value in a change, as the page sends it. */
const valueSchema = z.union([z.string(), z.array(z.string())]).optional();

/** One collected change, as the page sends it. */
export const changeSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  set: z.record(z.string(), valueSchema),
  add: z.array(z.string()),
  remove: z.array(z.string()),
  targets: z.array(
    z.strictObject({
      ref: z.strictObject({
        files: z.array(z.string()),
        cloud: z.strictObject({ album: z.string(), entry: z.string() }).optional(),
        fingerprint: z.string().optional(),
      }),
      was: z.record(z.string(), valueSchema),
    }),
  ),
  source: z.enum(["edit", "suggestion"]),
  reason: z.string().optional(),
});

/** A preview kept until it runs. */
type Kept =
  | {
      readonly kind: "facts";
      readonly plan: CloudPlan;
      readonly dev: boolean;
      readonly undoes?: string;
    }
  | {
      readonly kind: "arrange";
      readonly album: string;
      readonly title: string;
      readonly dev: boolean;
      readonly run: (job: Job) => Promise<unknown>;
    };

/** A facts preview as the page sees it. */
const factsView = (id: string, plan: CloudPlan, dev: boolean) => ({
  id,
  title: plan.title,
  album: plan.album,
  dev,
  pictures: plan.pictures.map((p) => ({ entry: p.entry, name: p.name, changes: p.changes })),
  newTags: plan.newTags,
});

/** A cloud edit's preview, as the page sees it. */
export type CloudPreview = ReturnType<typeof factsView>;

/** A history entry as the page sees it: what it was, and whether it can be undone. */
const entryView = ({ undo: _u, wrote: _w, cloud, ...shown }: LogEntry) => ({
  ...shown,
  kind: shown.kind ?? ("files" as const),
  undoable:
    !shown.undoneBy &&
    !shown.records &&
    shown.kind !== "sync" &&
    (shown.kind !== "cloud" || cloud !== undefined),
});

/** An album's history as the page sees it. */
const historyView = (localFile: string, album: string) =>
  readHistory(localFile, album).map(entryView);

/** An album's history entry, as the page sees it. */
export type HistoryEntry = ReturnType<typeof entryView>;

/** Numbers of a record's files, from the entries the page names. */
const numbers = (entries: readonly string[]): number[] =>
  entries.map((e) => {
    const n = Number(e);
    if (!Number.isInteger(n) || n < 1) throw new InputError(`${e} is no file number`);
    return n;
  });

/** The cloud edit and history routes, mounted beside the rest of the API. */
export const cloudEditApiOf = (ctx: AppContext) => {
  const kept = new Map<string, Kept>();
  let next = 0;
  const keep = (preview: Kept): string => {
    next += 1;
    const id = `e${next}`;
    kept.set(id, preview);
    for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP_PREVIEWS)))
      kept.delete(old);
    return id;
  };
  const place = (dev: boolean) => placeFromEnv(ctx.scanner.tool, dev);
  /** Works out a facts preview, keeps it, and gives it as the page sees it. */
  const previewFacts = async (
    album: string,
    changes: readonly Change[],
    signal: AbortSignal,
    undoes?: string,
  ) => {
    const dev = ctx.mode.dev;
    const plan = await ctx.jobs.run(
      "Previewing a cloud edit",
      () => planCloud(album, changes, place(dev)),
      signal,
    );
    return factsView(
      keep({ kind: "facts", plan, dev, ...(undoes === undefined ? {} : { undoes }) }),
      plan,
      dev,
    );
  };
  /** Previews an arrangement as its dry run, and keeps the job that runs it. */
  const previewArrange = async <
    P extends {
      readonly notes?: readonly string[];
      readonly removed?: readonly (string | number)[];
    },
  >(
    album: string,
    title: string,
    look: (job: Job) => Promise<P>,
    run: (job: Job, found: P) => Promise<unknown>,
  ) => {
    const dev = ctx.mode.dev;
    const found = await ctx.jobs.run(`Previewing: ${title}`, (job) =>
      look({ ...job, dev, dryRun: true }),
    );
    const notes = found.notes ?? (found.removed ?? []).map((r) => `remove ${String(r)}`);
    const id = keep({ kind: "arrange", album, title, dev, run: (job) => run(job, found) });
    return { id, title, album, dev, notes: [...notes] };
  };
  const albumSchema = z.object({ album: z.string().min(1) });
  return new Hono()
    .get("/history", checked("query", albumSchema), (c) =>
      c.json(historyView(ctx.localFile, c.req.valid("query").album)),
    )
    .get("/history/moved", (c) => {
      const file = join(dirname(ctx.localFile), REPORT_FILE);
      const lines = existsSync(file)
        ? readFileSync(file, "utf8")
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
        : [];
      return c.json({ lines });
    })
    .post(
      "/cloud-edit/preview",
      checked(
        "json",
        z.strictObject({ album: z.string().min(1), changes: z.array(changeSchema).min(1) }),
      ),
      async (c) => {
        const { album, changes } = c.req.valid("json");
        return c.json(await previewFacts(album, changes as Change[], c.req.raw.signal));
      },
    )
    .post("/cloud-edit/undo/:log", async (c) => {
      const entry = undoable(ctx.localFile, c.req.param("log"));
      if (entry.kind !== "cloud") throw new InputError(`${entry.title} wrote files: undo it there`);
      if (!entry.cloud) throw new InputError(`${entry.title} can't be undone: arrange it again`);
      const { album, entries } = entry.cloud;
      const changes: Change[] = entries.map((e) => ({
        id: `undo-${entry.id}-${e.entry}`,
        title: `Undo: ${entry.title}`,
        set: e.set,
        add: [],
        remove: [],
        targets: [{ ref: { files: [], cloud: { album, entry: e.entry } }, was: {} }],
        source: "edit",
      }));
      return c.json(await previewFacts(album, changes, c.req.raw.signal, entry.id));
    })
    .post(
      "/cloud-edit/arrange",
      checked(
        "json",
        z.strictObject({
          album: z.string().min(1),
          cover: z.string().optional(),
          order: z.array(z.string()).min(1).optional(),
          draft: z
            .strictObject({ entries: z.array(z.string()).min(1), draft: z.boolean() })
            .optional(),
          remove: z.array(z.string()).min(1).optional(),
        }),
      ),
      async (c) => {
        const { album, cover, order, draft, remove } = c.req.valid("json");
        const asked = [cover, order, draft, remove].filter((x) => x !== undefined).length;
        if (asked !== 1)
          throw new InputError(
            "arrange one thing at a time: the cover, the order, live or draft, or remove",
          );
        if (remove)
          return c.json(
            await previewArrange(
              album,
              `Remove ${remove.length === 1 ? remove[0] : `${remove.length} pictures`} from ${album}`,
              (job) => removeFiles(album, remove, job),
              (job, f) => removeFiles(album, remove, { ...job, confirm: f.removed.map(String) }),
            ),
          );
        if (album.startsWith("studio/clients/"))
          throw new InputError("a client gallery's cover, order and drafts are set on its page");
        if (cover !== undefined) {
          const set = { cover: numbers([cover])[0] as number };
          return c.json(
            await previewArrange(
              album,
              `Cover of ${album}`,
              async (job) => setItem(album, set, job),
              async (job) => setItem(album, set, job),
            ),
          );
        }
        if (order) {
          const set = { order: "list", numbers: numbers(order) };
          return c.json(
            await previewArrange(
              album,
              `Order of ${album}`,
              async (job) => setItem(album, set, job),
              async (job) => setItem(album, set, job),
            ),
          );
        }
        const { entries, draft: off } = draft as { entries: string[]; draft: boolean };
        const which = numbers(entries);
        return c.json(
          await previewArrange(
            album,
            `${off ? "Make drafts of" : "Put live"} ${entries.length} in ${album}`,
            async (job) => switchItem(album, off, which, job),
            async (job) => switchItem(album, off, which, job),
          ),
        );
      },
    )
    .post("/cloud-edit/:id/run", async (c) => {
      const id = c.req.param("id");
      const preview = kept.get(id);
      if (!preview) throw new InputError("that preview is gone: preview it again");
      // Taken out first, so a second click can't run it twice; back if it is refused.
      kept.delete(id);
      try {
        if (preview.kind === "arrange") {
          const { title, dev, run, album } = preview;
          await ctx.jobs.run(title, (job) => run({ ...job, dev }));
          const logged = logTo(ctx.localFile, [album], {
            title,
            files: 0,
            kind: "cloud",
            undo: [],
            wrote: [],
          }) as { id: string };
          ctx.jobs.tell({ type: "library" });
          return c.json({ title, written: 1, stamped: 0, failed: [] as string[], log: logged.id });
        }
        const { plan, dev, undoes } = preview;
        const done = await ctx.jobs.run(plan.title, (job) =>
          writeCloud(plan, place(dev), { ...job, dev }),
        );
        const entry = logTo(ctx.localFile, [plan.album], {
          title: plan.title,
          files: done.written,
          kind: "cloud",
          undo: [],
          wrote: [],
          cloud: {
            album: plan.album,
            entries: plan.pictures.map((p) => ({ entry: p.entry, set: p.was })),
          },
          ...(undoes === undefined ? {} : { undoes }),
        }) as { id: string };
        if (undoes !== undefined) markUndone(ctx.localFile, undoes, entry.id);
        addWaiting(ctx.localFile, plan.album, waitingOf(plan, entry.id));
        ctx.jobs.tell({ type: "library" });
        return c.json({
          title: plan.title,
          written: done.written,
          stamped: done.stamped,
          failed: [...done.failed],
          log: entry.id,
        });
      } catch (error) {
        if (error instanceof InputError) kept.set(id, preview);
        throw error;
      }
    })
    .get("/cloud-edit/waiting", checked("query", albumSchema), (c) =>
      c.json(readWaiting(ctx.localFile, c.req.valid("query").album)),
    )
    .post(
      "/cloud-edit/waiting/drop",
      checked(
        "json",
        z.strictObject({ album: z.string().min(1), ids: z.array(z.string()).min(1) }),
      ),
      (c) => {
        const { album, ids } = c.req.valid("json");
        return c.json({ dropped: dropWaiting(ctx.localFile, album, ids) });
      },
    );
};
