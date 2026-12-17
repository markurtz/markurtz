// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's writes to files: words, tags, releases, places and times, by hand or as the fixer
 * guesses them, and tag renames, merges and retirements across the library.
 *
 * Every write is previewed first. The preview stays on the server under an id, and the page sends
 * back only that id (with the guesses it accepts), so what is written is what was shown: a file
 * that changed since is refused. Each write goes in the job log with the old values, and can be
 * undone from there.
 *
 * @module
 */

import { statSync } from "node:fs";
import { Hono } from "hono";
import { z } from "zod";
import { mergeTags, renameTag, retireTags, type TagChange } from "../catalog/tags.ts";
import {
  type EditPlan,
  type EditResult,
  type FileEdit,
  planEdits,
  type Stamp,
  writeEdits,
} from "../meta/edit.ts";
import { type Fact, FACT_NAMES } from "../meta/facts.ts";
import { confirmOf, type FixInput, fixWith, type FixResult } from "../meta/fix.ts";
import { InputError, type Job } from "../shared/job.ts";
import { logWrite, markUndone, readLog, undoable } from "./log.ts";
import { readLibrary } from "./library.ts";
import { type AppContext, checked, inLibrary } from "./server.ts";
import { changeTitle, picturesIn, type TagChangeInput, tagEdits, tagsOf } from "./tags.ts";

/** How many previews the server keeps; older ones must be previewed again. */
export const KEEP_PREVIEWS = 50;

/** One picture's edit, as the page sends it. */
const editSchema = z.strictObject({
  files: z.array(z.string()).min(1),
  set: z.partialRecord(z.enum(FACT_NAMES as [Fact, ...Fact[]]), z.string()).optional(),
  clear: z.array(z.enum(FACT_NAMES as [Fact, ...Fact[]])).optional(),
  add: z.array(z.string()).optional(),
  remove: z.array(z.string()).optional(),
});

/** What the fixer is asked, as the page sends it. */
const fixSchema = z.strictObject({
  files: z.array(z.string()).min(1),
  only: z.array(z.enum(["times", "places"])).min(1),
  shift: z.string().optional(),
  zone: z.string().optional(),
  place: z.string().optional(),
  rezone: z.boolean().optional(),
  pairs: z.array(z.strictObject({ camera: z.string(), phone: z.string() })).optional(),
});

/** A change of tags, as the page sends it. */
const tagSchema = z.strictObject({
  verb: z.enum(["rename", "merge", "retire"]),
  tags: z.array(z.string()).min(1),
  into: z.string().optional(),
});

/** A preview the server keeps until it is written. */
type Kept =
  | { readonly kind: "edit"; readonly title: string; readonly plan: EditPlan }
  | {
      readonly kind: "fix";
      readonly title: string;
      readonly result: FixResult;
      readonly stamps: ReadonlyMap<string, Stamp>;
    }
  | {
      readonly kind: "tags";
      readonly title: string;
      readonly plan: EditPlan;
      readonly input: TagChangeInput;
      readonly records?: TagChange;
    };

/** A preview as the page sees it: every field that changes, and what else it found. */
const shownOf = (id: string, title: string, r: FixResult, records?: TagChange) => ({
  id,
  title,
  changes: r.changes.map((c, n) => ({ ...c, key: r.confirm[n] as string })),
  guesses: r.guesses,
  gaps: r.gaps,
  conflicts: r.conflicts,
  rounds: r.rounds,
  skipped: r.skipped,
  ...(records
    ? { records: { files: records.files, items: records.items.map((i) => i.path) } }
    : {}),
});

/** A write as the page sees it. */
const writtenOf = (r: EditResult, log: string | undefined) => ({
  written: r.written,
  failed: r.failed,
  lightroom: r.lightroom,
  ...(log === undefined ? {} : { log }),
});

/** The edits that write accepted changes, a file at a time: a blank value clears the fact. */
export const editsOf = (
  changes: FixResult["changes"],
  keys: readonly string[],
  confirm: readonly string[],
): FileEdit[] => {
  const want = new Set(keys);
  const byFile = new Map<string, { set: Partial<Record<Fact, string>>; clear: Fact[] }>();
  changes.forEach((c, n) => {
    if (!want.has(confirm[n] as string) || !(FACT_NAMES as readonly string[]).includes(c.field))
      return;
    const own = byFile.get(c.file) ?? { set: {}, clear: [] };
    if (c.to === "") own.clear.push(c.field as Fact);
    else own.set[c.field as Fact] = c.to;
    byFile.set(c.file, own);
  });
  return [...byFile].map(([file, own]): FileEdit => {
    const edit: { files: string[]; set?: typeof own.set; clear?: Fact[] } = { files: [file] };
    if (Object.keys(own.set).length) edit.set = own.set;
    if (own.clear.length) edit.clear = own.clear;
    return edit;
  });
};

/** Each file's size and modified time now. */
const stampsNow = (files: readonly string[]): Map<string, Stamp> =>
  new Map(
    files.flatMap((f) => {
      const s = statOf(f);
      return s ? [[f, s] as const] : [];
    }),
  );

/** A file's size and modified time, or nothing for one that's gone. */
const statOf = (file: string): Stamp | undefined => {
  try {
    const { size, mtimeMs } = statSync(file);
    return { size, mtimeMs };
  } catch {
    return undefined;
  }
};

/** Runs a catalog tag change, or nothing when the records don't have its tags. */
const recordChange = (input: TagChangeInput, job: Job): TagChange | undefined => {
  try {
    if (input.verb === "rename")
      return renameTag(input.tags[0] as string, input.into as string, job);
    if (input.verb === "merge") return mergeTags(input.tags, input.into as string, job);
    return retireTags(input.tags, job);
  } catch (error) {
    // Tags only in files, not yet in any record, change in the files alone.
    if (error instanceof InputError && error.message.startsWith("no tag ")) return undefined;
    throw error;
  }
};

/** The API's writes, mounted beside the rest of it. */
export const editApiOf = (ctx: AppContext) => {
  const kept = new Map<string, Kept>();
  let next = 0;
  const keep = (preview: Kept): string => {
    next += 1;
    const id = String(next);
    kept.set(id, preview);
    for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP_PREVIEWS)))
      kept.delete(old);
    return id;
  };
  const folders = (): readonly string[] => readLibrary(ctx.envFile).folders;
  const { tool } = ctx.scanner;
  const own = (files: readonly string[]): string[] => files.map((f) => inLibrary(f, ctx.envFile));
  /** Writes an edit plan, logs it, and says what it did. */
  const write = async (title: string, plan: EditPlan, job: Job, undoes?: string) => {
    const done = await writeEdits(tool, plan, job);
    const entry = done.undo.length
      ? logWrite(folders(), {
          title,
          files: done.written,
          undo: done.undo,
          ...(undoes === undefined ? {} : { undoes }),
        })
      : undefined;
    return { done, entry };
  };

  return new Hono()
    .post(
      "/edits",
      checked(
        "json",
        z.strictObject({ title: z.string().min(1), edits: z.array(editSchema).min(1) }),
      ),
      async (c) => {
        const { title, edits } = c.req.valid("json");
        const asked = (edits as FileEdit[]).map((e) =>
          Object.assign({}, e, { files: own(e.files) }),
        );
        const plan = await ctx.jobs.run(
          `Previewing ${title.toLowerCase()}`,
          () => planEdits(tool, asked),
          c.req.raw.signal,
        );
        const preview = await writeEdits(tool, plan, { dryRun: true });
        return c.json(shownOf(keep({ kind: "edit", title, plan }), title, preview));
      },
    )
    .post(
      "/fixes",
      checked("json", z.strictObject({ title: z.string().min(1), fix: fixSchema })),
      async (c) => {
        const { title, fix } = c.req.valid("json");
        const files = own(fix.files);
        const { files: _files, ...input } = fix as FixInput & { files: string[] };
        const tracks = readLibrary(ctx.envFile).timeline;
        const result = await ctx.jobs.run(
          `Working out ${title.toLowerCase()}`,
          (job) => fixWith(tool, files, { ...input, tracks }, { ...job, dryRun: true }),
          c.req.raw.signal,
        );
        const stamps = stampsNow(result.changes.map((x) => x.file));
        return c.json(shownOf(keep({ kind: "fix", title, result, stamps }), title, result));
      },
    )
    .post("/tags/change", checked("json", tagSchema), async (c) => {
      const input = c.req.valid("json") as TagChangeInput;
      const title = changeTitle(input);
      const { plan, records } = await ctx.jobs.run(
        `Previewing: ${title}`,
        async () => {
          const pictures = await picturesIn(tool, folders());
          return {
            plan: await planEdits(tool, tagEdits(pictures, input)),
            records: recordChange(input, { dryRun: true }),
          };
        },
        c.req.raw.signal,
      );
      const preview = await writeEdits(tool, plan, { dryRun: true });
      return c.json(
        shownOf(
          keep({ kind: "tags", title, plan, input, ...(records ? { records } : {}) }),
          title,
          preview,
          records,
        ),
      );
    })
    .post(
      "/previews/:id/write",
      checked("json", z.strictObject({ accept: z.array(z.string()).optional() })),
      async (c) => {
        const id = c.req.param("id");
        const preview = kept.get(id);
        if (!preview) throw new InputError("that preview is gone: preview it again");
        const { accept } = c.req.valid("json");
        const out = await ctx.jobs.run(preview.title, async (job) => {
          if (preview.kind === "fix") {
            const moved = [...preview.stamps].filter(([f, s]) => {
              const now = statOf(f);
              return !now || now.size !== s.size || now.mtimeMs !== s.mtimeMs;
            });
            if (moved.length)
              throw new InputError(
                `changed since the preview, so nothing was written: ${moved.map(([f]) => f).join(", ")}`,
              );
            const confirm = confirmOf(preview.result.changes);
            const edits = editsOf(preview.result.changes, accept ?? confirm, confirm);
            if (!edits.length) throw new InputError("accept a change to write");
            return write(preview.title, await planEdits(tool, edits), job);
          }
          const done = await write(preview.title, preview.plan, job);
          if (preview.kind === "tags" && preview.records) recordChange(preview.input, job);
          return done;
        });
        kept.delete(id);
        return c.json(writtenOf(out.done, out.entry?.id));
      },
    )
    .get("/log", (c) =>
      c.json(
        readLog(folders()).map((e) => {
          const { undo: _undo, ...shown } = e;
          return shown;
        }),
      ),
    )
    .post("/log/:id/undo", async (c) => {
      const entry = undoable(folders(), c.req.param("id"));
      const title = `Undo: ${entry.title}`;
      const out = await ctx.jobs.run(title, async (job) =>
        write(title, await planEdits(tool, entry.undo), job, entry.id),
      );
      if (out.entry) markUndone(folders(), entry.id, out.entry.id);
      return c.json(writtenOf(out.done, out.entry?.id));
    })
    .get("/towns", checked("query", z.object({ q: z.string().min(1) })), async (c) => {
      const town = await ctx.scanner.places.named(c.req.valid("query").q);
      return c.json(town?.at ? { town } : { town: null });
    })
    .get("/tags", async (c) =>
      c.json(
        await ctx.jobs.run(
          "Reading the library's tags",
          async () => tagsOf(await picturesIn(tool, folders())),
          c.req.raw.signal,
        ),
      ),
    );
};
