// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The routes for editing what only the cloud has, and each album's history.
 *
 * Like every write, a cloud edit is previewed first and kept on the server under an id; the page
 * sends back only that id, so what runs is what was shown. Facts go through {@link planCloud}. A
 * cloud edit goes in the album's history with what puts it back, and waits to be written back
 * into the picture's own files once its folder is here.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { itemOf } from "../../catalog/records.ts";
import { InputError, noDevHost } from "../../shared/job.ts";
import type { Change, FactValue } from "../albums/types.ts";
import { type LogEntry, logTo, markUndone, readHistory } from "../history/log.ts";
import { albumPath, type AppContext, checked } from "../server.ts";
import {
  type CloudPlan,
  type FactChange,
  factText,
  placeFromEnv,
  planCloud,
  writeCloud,
} from "./edit.ts";
import { addWaiting, dropWaiting, readWaiting, waitingOf } from "./waiting.ts";
import { albumClaim, keeperOf } from "../sync/keep.ts";

/** A fact's value in a change, as the page sends it. */
const valueSchema = z.union([z.string(), z.array(z.string())]).optional();

/** One collected change, as the page sends it. */
const changeSchema = z.strictObject({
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
  album: z.string().optional(),
});

/** A row of a cloud review: a fact's change, marked when it changed since the edit undone. */
type ReviewRow = FactChange & { readonly since?: true };

/** What an undone edit wrote, by entry and fact: an undo marks the facts changed since. */
type Wrote = ReadonlyMap<string, Readonly<Record<string, FactValue>>>;

/** A facts preview as the page sees it; an undo's rows say where a fact changed since the edit. */
const factsView = (id: string, plan: CloudPlan, dev: boolean, wrote?: Wrote) => ({
  id,
  title: plan.title,
  album: plan.album,
  dev,
  pictures: plan.pictures.map((p) => ({
    entry: p.entry,
    name: p.name,
    changes: p.changes.map((c): ReviewRow => {
      const own = wrote?.get(p.entry);
      const since = own !== undefined && c.field in own && factText(own[c.field]) !== c.from;
      return since ? { ...c, since: true } : c;
    }),
  })),
  newTags: plan.newTags,
});

/** A cloud edit's preview, as the page sees it. */
export type CloudPreview = ReturnType<typeof factsView>;

/** A history entry as the page sees it: what it was, and whether it can be undone. */
const entryView = ({ undo: _u, wrote, cloud, ...shown }: LogEntry) => ({
  ...shown,
  /** The facts it changed, each once, in the order first written. */
  fields: [
    ...new Set([
      ...wrote.map((w) => w.field),
      ...(cloud?.entries.flatMap((e) => Object.keys(e.wrote ?? e.set)) ?? []),
    ]),
  ],
  kind: shown.kind ?? ("files" as const),
  undoable: !shown.undoneBy && !shown.records && (shown.kind !== "cloud" || cloud !== undefined),
});

/** An album's history as the page sees it. */
const historyView = (localFile: string, album: string) =>
  readHistory(localFile, album).map(entryView);

/** An album's history entry, as the page sees it. */
export type HistoryEntry = ReturnType<typeof entryView>;

/** Works out a facts preview, keeps it until it runs, and gives it as the page sees it. */
const previewFacts = async (
  ctx: AppContext,
  album: string,
  changes: readonly Change[],
  signal: AbortSignal,
  undoes?: { readonly log: string; readonly wrote: Wrote },
) => {
  const { dev } = ctx.mode;
  // Only client galleries have a dev host.
  if (itemOf(album).kind !== "gallery") noDevHost({ dev }, `editing ${album} on the site`);
  const place = () => placeFromEnv(ctx.scanner.tool, dev);
  const plan = await ctx.jobs.run(
    "Previewing a site edit",
    () => planCloud(album, changes, place()),
    signal,
  );
  const id = keeperOf(ctx).keep({
    title: plan.title,
    // It holds the album as its Sync does: one writer at a time.
    claim: albumClaim(plan.album),
    run: async (job, begin) => {
      let done: Awaited<ReturnType<typeof writeCloud>>;
      try {
        done = await writeCloud(plan, place(), { ...job, dev, begin });
      } finally {
        ctx.forgetGalleries?.();
      }
      const entry = logTo(ctx.localFile, [plan.album], {
        title: plan.title,
        files: done.written,
        kind: "cloud",
        undo: [],
        wrote: [],
        cloud: {
          album: plan.album,
          entries: plan.pictures.map((p) => ({ entry: p.entry, set: p.was, wrote: p.now })),
        },
        ...(undoes === undefined ? {} : { undoes: undoes.log }),
      }) as { id: string };
      if (undoes !== undefined) markUndone(ctx.localFile, undoes.log, entry.id);
      addWaiting(ctx.localFile, plan.album, waitingOf(plan, entry.id));
      ctx.jobs.tell({ type: "library" });
      return {
        title: plan.title,
        written: done.written,
        stamped: done.stamped,
        failed: [...done.failed],
        unstamped: [...done.unstamped],
        log: entry.id,
      };
    },
  });
  return factsView(id, plan, dev, undoes?.wrote);
};

/**
 * Previews putting back what an edit on the site changed.
 *
 * @throws InputError for one that kept nothing to put back.
 */
export const previewCloudUndo = (
  ctx: AppContext,
  entry: LogEntry,
  signal: AbortSignal,
): Promise<CloudPreview> => {
  if (!entry.cloud)
    throw new InputError(`${entry.title} can't be undone: it kept nothing to put back`);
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
  const wrote = new Map(entries.flatMap((e) => (e.wrote ? [[e.entry, e.wrote] as const] : [])));
  return previewFacts(ctx, album, changes, signal, { log: entry.id, wrote });
};

/** The cloud edit and history routes, mounted beside the rest of the API. */
export const cloudEditApiOf = (ctx: AppContext) => {
  const albumSchema = z.object({ album: albumPath });
  return new Hono()
    .get("/history", checked("query", albumSchema), (c) =>
      c.json(historyView(ctx.localFile, c.req.valid("query").album)),
    )
    .post(
      "/cloud-edit/preview",
      checked("json", z.strictObject({ album: albumPath, changes: z.array(changeSchema).min(1) })),
      async (c) => {
        const { album, changes } = c.req.valid("json");
        return c.json(await previewFacts(ctx, album, changes as Change[], c.req.raw.signal));
      },
    )
    .get("/cloud-edit/waiting", checked("query", albumSchema), (c) =>
      c.json(readWaiting(ctx.localFile, c.req.valid("query").album)),
    )
    .post(
      "/cloud-edit/waiting/drop",
      checked("json", z.strictObject({ album: albumPath, ids: z.array(z.string()).min(1) })),
      (c) => {
        const { album, ids } = c.req.valid("json");
        return c.json({ dropped: dropWaiting(ctx.localFile, album, ids) });
      },
    );
};
