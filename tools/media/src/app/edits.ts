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

import { basename } from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import {
  mergeTags,
  renameTag,
  retireTags,
  type Tag,
  type TagChange,
  tagText,
} from "../catalog/tags.ts";
import {
  type EditPlan,
  type EditResult,
  type FileEdit,
  planEdits,
  type Stamp,
  stampOf,
  unchangedSince,
  writeEdits,
} from "../meta/edit.ts";
import { type Fact, FACT_NAMES } from "../meta/facts.ts";
import { formatOf, makeSheet, planSheet } from "../meta/sheet.ts";
import type { Change } from "../meta/engine.ts";
import { type FixInput, fixWith, type FixResult } from "../meta/fix.ts";
import { InputError, type Job } from "../shared/job.ts";
import { type LogEntry, logWrite, markUndone, readLog, undoable, type Wrote } from "./log.ts";
import { foldersOf, readLocal } from "./albums/local.ts";
import { type AppContext, checked, inFolders } from "./server.ts";
import {
  changeOf,
  changeTitle,
  facesIn,
  picturesIn,
  type TagChangeInput,
  tagEdits,
  tagsOf,
} from "./tags.ts";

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
  | {
      readonly kind: "edit";
      readonly title: string;
      readonly plan: EditPlan;
      /**
       * For a preview chosen a picture at a time: its edits, and each file's picture by its lead
       * file, which the page accepts or leaves.
       */
      readonly pictures?: { readonly edits: readonly FileEdit[]; readonly leads: Leads };
    }
  | {
      readonly kind: "fix";
      readonly title: string;
      readonly result: FixResult;
      readonly stamps: ReadonlyMap<string, Stamp>;
    }
  | {
      readonly kind: "undo";
      readonly title: string;
      readonly plan: EditPlan;
      /** The log entry it undoes. */
      readonly undoes: string;
    }
  | {
      readonly kind: "tags";
      readonly title: string;
      readonly plan: EditPlan;
      readonly input: TagChangeInput;
      readonly records?: TagChange;
    };

/** Facts that go together: a guess of one is accepted or left with the others. */
const LINKED: Readonly<Record<string, string>> = {
  lat: "place",
  lon: "place",
  town: "place",
  state: "place",
  country: "place",
  countryCode: "place",
  taken: "time",
  zone: "time",
};

/** A change's key: its file, and its field or the facts it goes with. */
export const keyOf = (c: { readonly file: string; readonly field: string }): string =>
  `${c.file}\u0000${LINKED[c.field] ?? c.field}`;

/** Each file's picture, by the picture's lead file. */
type Leads = ReadonlyMap<string, string>;

/** A field an undo leaves alone, since it changed after the write. */
export interface Held {
  readonly file: string;
  readonly field: string;
}

/**
 * A preview as the page sees it: every field that changes, and what else it found. The fixer's
 * changes are guesses, so the page may choose among them, a place's or a time's facts together;
 * other previews are written whole.
 */
const shownOf = (
  id: string,
  title: string,
  r: FixResult,
  more: { records?: TagChange; choose?: boolean; held?: readonly Held[]; leads?: Leads } = {},
) => ({
  id,
  title,
  choose: more.choose === true || more.leads !== undefined,
  // Chosen a picture at a time, each file's changes go with its picture's.
  pictures: more.leads !== undefined,
  changes: r.changes.map((c) => ({
    ...c,
    key: keyOf({ file: more.leads?.get(c.file) ?? c.file, field: c.field }),
  })),
  guesses: r.guesses,
  gaps: r.gaps,
  conflicts: r.conflicts,
  rounds: r.rounds,
  skipped: r.skipped,
  held: more.held ?? [],
  ...(more.records
    ? { records: { files: more.records.files, items: more.records.items.map((i) => i.path) } }
    : {}),
});

/** A preview as the page sees it. */
export type Previewed = ReturnType<typeof shownOf>;

/** A write as the page sees it. */
const writtenOf = (r: EditResult, entry: LogEntry | undefined) => ({
  written: r.written,
  failed: r.failed,
  lightroom: r.lightroom,
  ...(entry === undefined ? {} : { log: entry.id }),
  ...(entry?.records ? { records: true as const } : {}),
});

/** A write as the page sees it. */
export type Written = ReturnType<typeof writtenOf>;

/** The edits that write accepted changes, a file at a time: a blank value clears the fact. */
export const editsOf = (changes: FixResult["changes"], keys: readonly string[]): FileEdit[] => {
  const want = new Set(keys);
  const byFile = new Map<string, { set: Partial<Record<Fact, string>>; clear: Fact[] }>();
  for (const c of changes) {
    if (!want.has(keyOf(c)) || !(FACT_NAMES as readonly string[]).includes(c.field)) continue;
    const own = byFile.get(c.file) ?? { set: {}, clear: [] };
    if (c.to === "") own.clear.push(c.field as Fact);
    else own.set[c.field as Fact] = c.to;
    byFile.set(c.file, own);
  }
  return [...byFile].map(([file, own]): FileEdit => {
    const edit: { files: string[]; set?: typeof own.set; clear?: Fact[] } = { files: [file] };
    if (Object.keys(own.set).length) edit.set = own.set;
    if (own.clear.length) edit.clear = own.clear;
    return edit;
  });
};

/**
 * An undo's edits without the fields changed since the write: each field whose value now is not
 * what the write left there stays as it is.
 */
export const undoNow = (
  undo: readonly FileEdit[],
  now: readonly Change[],
  wrote: readonly Wrote[],
): { edits: FileEdit[]; held: Held[] } => {
  const left = new Map(wrote.map((w) => [`${w.file}\u0000${w.field}`, w.to]));
  // A field changed since holds the facts it goes with too, so a time keeps its zone.
  const changed = new Set(
    now
      .filter((c) => {
        const to = left.get(`${c.file}\u0000${c.field}`);
        return to !== undefined && to !== c.from;
      })
      .map(keyOf),
  );
  const held: Held[] = [];
  const kept = (file: string, field: string): boolean => {
    if (!changed.has(keyOf({ file, field }))) return true;
    held.push({ file, field });
    return false;
  };
  const edits = undo.flatMap((e): FileEdit[] => {
    const file = e.files[0] as string;
    const set = Object.fromEntries(Object.entries(e.set ?? {}).filter(([f]) => kept(file, f)));
    const clear = (e.clear ?? []).filter((f) => kept(file, f));
    if (!Object.keys(set).length && !clear.length) return [];
    return [
      {
        files: e.files,
        ...(Object.keys(set).length ? { set } : {}),
        ...(clear.length ? { clear } : {}),
      },
    ];
  });
  return { edits, held };
};

/** Each file's size and modified time now. */
const stampsNow = (files: readonly string[]): Map<string, Stamp> =>
  new Map(
    files.flatMap((f) => {
      const s = stampOf(f);
      return s ? [[f, s] as const] : [];
    }),
  );

/** Runs a catalog tag change, or nothing when the records don't have its tags. */
const recordChange = (input: TagChangeInput, job: Job): TagChange | undefined => {
  try {
    if (input.verb === "rename")
      return renameTag(input.tags[0] as string, input.into as string, job);
    if (input.verb === "merge")
      return mergeTags(input.tags, tagText(changeOf(input).into as Tag), job);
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
  const folders = (): readonly string[] => foldersOf(readLocal(ctx.localFile));
  const { tool } = ctx.scanner;
  const own = (files: readonly string[]): string[] => files.map((f) => inFolders(f, ctx.localFile));
  /**
   * Writes an edit plan, then anything that goes with it once every file is written, logs it,
   * and says what it did.
   */
  const write = async (
    title: string,
    plan: EditPlan,
    job: Job,
    more: { undoes?: string; after?: () => void } = {},
  ) => {
    const done = await writeEdits(tool, plan, job);
    // Logged before the records change, so the files' writes are kept even if it fails; an
    // entry that may have changed records isn't undone here.
    const records = more.after !== undefined && !done.failed.length;
    const entry = done.undo.length
      ? logWrite(folders(), {
          title,
          files: done.written,
          undo: done.undo,
          wrote: done.wrote.map(({ file, field, to }) => ({ file, field, to })),
          ...(more.undoes === undefined ? {} : { undoes: more.undoes }),
          ...(records ? { records: true as const } : {}),
        })
      : undefined;
    if (records) more.after?.();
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
          `Previewing: ${title}`,
          // A value the files can't take is named by its picture's file.
          () => planEdits(tool, asked, (_n, e) => basename(e.files[0] as string)),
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
        const tracks = readLocal(ctx.localFile).timeline;
        const result = await ctx.jobs.run(
          `Working out: ${title}`,
          (job) => fixWith(tool, files, { ...input, tracks }, { ...job, dryRun: true }),
          c.req.raw.signal,
        );
        const stamps = stampsNow(result.changes.map((x) => x.file));
        return c.json(
          shownOf(keep({ kind: "fix", title, result, stamps }), title, result, { choose: true }),
        );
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
          records ? { records } : {},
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
        // Taken out before writing, so a second click can't write it twice.
        kept.delete(id);
        const { accept } = c.req.valid("json");
        const out = await ctx.jobs
          .run(preview.title, async (job) => {
            if (preview.kind === "fix") {
              unchangedSince(preview.stamps);
              const edits = editsOf(
                preview.result.changes,
                accept ?? preview.result.changes.map(keyOf),
              );
              if (!edits.length) throw new InputError("accept a change to write");
              return write(
                preview.title,
                await planEdits(tool, edits, undefined, { naming: false }),
                job,
              );
            }
            if (preview.kind === "edit" && preview.pictures && accept) {
              const { edits, leads } = preview.pictures;
              const want = new Set(accept);
              const chosen = edits.filter((e) =>
                [...want].some((k) => k.startsWith(`${leads.get(e.files[0] as string)}\u0000`)),
              );
              if (!chosen.length) throw new InputError("accept a change to write");
              unchangedSince(preview.plan.stamps);
              return write(preview.title, await planEdits(tool, chosen), job);
            }
            if (preview.kind === "undo") {
              const done = await write(preview.title, preview.plan, job, {
                undoes: preview.undoes,
              });
              if (done.entry) markUndone(folders(), preview.undoes, done.entry.id);
              return done;
            }
            if (preview.kind === "tags" && preview.records) {
              const { input, records } = preview;
              const now = recordChange(input, { dryRun: true });
              if (JSON.stringify(now?.items) !== JSON.stringify(records.items))
                throw new InputError(
                  "the media records changed since the preview: preview it again",
                );
              return write(preview.title, preview.plan, job, {
                after: () => recordChange(input, job),
              });
            }
            return write(preview.title, preview.plan, job);
          })
          .catch((error: unknown) => {
            // Refused before anything was written: it can be written once it's fixed.
            if (error instanceof InputError) kept.set(id, preview);
            throw error;
          });
        return c.json(writtenOf(out.done, out.entry));
      },
    )
    .get("/log", (c) =>
      c.json(
        readLog(folders()).map((e) => {
          const { undo: _undo, wrote: _wrote, ...shown } = e;
          return shown;
        }),
      ),
    )
    .post("/log/:id/undo", async (c) => {
      const entry = undoable(folders(), c.req.param("id"));
      const title = `Undo: ${entry.title}`;
      const { plan, held } = await ctx.jobs.run(
        `Previewing: ${title}`,
        async () => {
          const first = await planEdits(tool, entry.undo, undefined, { naming: false });
          const left = undoNow(entry.undo, first.plan.changes, entry.wrote);
          return {
            plan: left.held.length
              ? await planEdits(tool, left.edits, undefined, { naming: false })
              : first,
            held: left.held,
          };
        },
        c.req.raw.signal,
      );
      const preview = await writeEdits(tool, plan, { dryRun: true });
      return c.json(
        shownOf(keep({ kind: "undo", title, plan, undoes: entry.id }), title, preview, { held }),
      );
    })
    .post(
      "/sheets",
      checked(
        "json",
        z.strictObject({
          folder: z.string(),
          format: z.enum(["csv", "yaml"]),
          select: z.string().optional(),
        }),
      ),
      async (c) => {
        const { folder, format, select } = c.req.valid("json");
        const base = inFolders(folder, ctx.localFile);
        const sheet = await ctx.jobs.run(
          `Making a sheet of ${basename(base)}`,
          () => makeSheet([base], select === undefined ? {} : { select }, format, base),
          c.req.raw.signal,
        );
        return c.json({ text: sheet.text, rows: sheet.rows, skipped: sheet.skipped });
      },
    )
    .post(
      "/sheets/apply",
      checked(
        "json",
        z.strictObject({ folder: z.string(), name: z.string().min(1), text: z.string() }),
      ),
      async (c) => {
        const { folder, name, text } = c.req.valid("json");
        const base = inFolders(folder, ctx.localFile);
        const title = `Sheet ${name}`;
        const plan = await ctx.jobs.run(
          `Previewing: ${title}`,
          // Each file is checked before anything reads it.
          () => planSheet(tool, text, formatOf(name), base, (f) => inFolders(f, ctx.localFile)),
          c.req.raw.signal,
        );
        const preview = await writeEdits(tool, plan, { dryRun: true });
        return c.json(shownOf(keep({ kind: "edit", title, plan }), title, preview));
      },
    )
    .get("/faces", async (c) =>
      c.json(
        await ctx.jobs.run(
          "Reading the library's faces",
          async () => facesIn(await picturesIn(tool, folders())),
          c.req.raw.signal,
        ),
      ),
    )
    .post(
      "/faces/tag",
      checked(
        "json",
        z.strictObject({
          name: z.string().min(1),
          tag: z.string().min(1),
          files: z.array(z.string()).optional(),
        }),
      ),
      async (c) => {
        const { name, tag, files } = c.req.valid("json");
        const asked = files ? new Set(own(files)) : undefined;
        const { plan, edits, leads } = await ctx.jobs.run(
          `Finding ${name}'s faces`,
          async () => {
            const library = await picturesIn(tool, folders());
            const face = facesIn(library).find((f) => f.name.toLowerCase() === name.toLowerCase());
            const untagged = new Set(face?.untagged.filter((f) => !asked || asked.has(f)));
            const pictures = library.filter((p) => untagged.has(p.files[0] as string));
            if (!pictures.length) throw new InputError(`no picture of ${name} is left to tag`);
            const these: FileEdit[] = pictures.map((p) => ({ files: [...p.files], add: [tag] }));
            return {
              plan: await planEdits(tool, these),
              edits: these,
              leads: new Map(
                pictures.flatMap((p) => p.files.map((f) => [f, p.files[0] as string])),
              ),
            };
          },
          c.req.raw.signal,
        );
        const n = edits.length;
        const [group = "", ...path] = tag.split("|");
        const shown = [group.charAt(0).toUpperCase() + group.slice(1), ...path].join(" › ");
        const title = `${shown} for ${n} ${n === 1 ? "picture" : "pictures"} of ${name}`;
        const preview = await writeEdits(tool, plan, { dryRun: true });
        return c.json(
          shownOf(keep({ kind: "edit", title, plan, pictures: { edits, leads } }), title, preview, {
            leads,
          }),
        );
      },
    )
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
