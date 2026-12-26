// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's routes, under /api/site: the page an address shows (with its failed checks), every
 * page for Search, the write-at-once edits, the files beside them (site.yaml's settings and labels,
 * a page's Cooklang), Changes and its Undo, Publish and how its pull request stands, a page's
 * History, and whether the site still draws a page. A write over a file that changed since the panel
 * read it is refused with 409 and the
 * page as it is now, so the panel can show the clash and keep what was typed; an Undo over a
 * changed file is refused with 409 too.
 *
 * @module
 */

import { createWriteStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeStream } from "node:stream/web";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { dropHeld, moveHeld } from "../app/albums/held.ts";
import { checked } from "../app/server.ts";
import { localDir } from "../catalog/records.ts";
import { toolkitNamesIn } from "../catalog/gear.ts";
import { readFolder } from "../catalog/new.ts";
import { readCook, writeCook } from "./cook.ts";
import { entriesApiOf } from "./entries.ts";
import { changeLabel, labelsIn } from "./labels.ts";
import { writeSettings } from "./settings.ts";
import { refuseInDev } from "../shared/dev.ts";
import { InputError } from "../shared/job.ts";
import type { Storage } from "../storage.ts";
import { catchUp } from "./catchup.ts";
import {
  changesOf,
  deletePage,
  heldPages,
  liveText,
  type PageChanges,
  putBack,
  trashName,
  undoField,
  undoFile,
} from "./changes.ts";
import {
  pageChecks,
  pageFolders,
  pagesIn,
  pictureKeysIn,
  readPage,
  shownAt,
  siteFileIn,
  StaleError,
  writePage,
} from "./document.ts";
import {
  deleteEntry,
  deletePlan,
  duplicateEntry,
  duplicateRow,
  lifeOf,
  albumFrom,
  newEntry,
  newForm,
  PlanChangedError,
  renameEntry,
  renamePlan,
} from "./life.ts";
import { needsOf, needsPages } from "./needs.ts";
import { SAID_KEY, undoSaid } from "./said.ts";
import { must, runnerIn, RunError, type Runner } from "./git.ts";
import { editNames } from "./names.ts";
import { activityOf, historyOf, saveLog } from "./history.ts";
import {
  MAIN,
  planPublish,
  publish,
  type PublishContext,
  type Published,
  standingOf,
  takeBack,
  takeBackPlan,
} from "./publish.ts";
import { stagedIn, stagedNumbers, stageFile } from "./stage.ts";
import { dropTicked, moveTicked } from "../sync/ticked.ts";
import { pathOfFolder, RECORD_NAME } from "@markurtz/media-contract/records";
import type { Check } from "./integration.ts";

/** What the routes need; everything but the content folder has its usual default. */
export interface SiteContext {
  /** The site's content folder. */
  readonly content: string;
  /** Runs git and gh in the repository (a stand-in in tests). */
  readonly run?: Runner;
  /** The repository's root: two folders above the site's. */
  readonly root?: string;
  /** The host Publish uploads to: the one .env names, read when Publish runs. */
  readonly host: () => Storage;
  /** The staging folder. */
  readonly staged: string;
  /** The panel's save log. */
  readonly saves: string;
  /** Draws a page in the site's dev server, to say whether the site still can. */
  readonly check?: Check;
  /** How many picture edits each album holds for Publish; none held when left out. */
  readonly held?: () => Readonly<Record<string, number>>;
  /** Told a page's new address once it is renamed, so what the app keeps for it goes with it. */
  readonly moved?: (from: string, to: string) => void;
  /** Told a page is deleted, so the app lets go of what it keeps for it. */
  readonly gone?: (path: string) => void;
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

/** Where Publish stands while it runs, and how it ended. */
export type Publishing =
  | { readonly state: "idle" }
  | { readonly state: "running"; readonly step: string }
  | {
      readonly state: "done";
      readonly published: Published;
      /** Why History has no line for it, when the line couldn't be written. */
      readonly unlogged?: string;
    }
  | { readonly state: "failed"; readonly message: string };

/** The folder of a page.yaml, from the content folder: `` for Home's. */
const folderOfDoc = (file: string): string => file.split("/").slice(0, -1).join("/");

/** What a run of git or gh answers, or a 502 saying why it failed. */
const answered = async <T>(c: Context, work: () => Promise<T>) => {
  try {
    return c.json(await work());
  } catch (error) {
    if (error instanceof RunError) return c.json({ error: error.message }, 502);
    throw error;
  }
};

/** Why a dropped picture can't go on its page, in the person's words. */
const dropRefusal = (name: string, why: string): string =>
  /exiftool|fingerprint|pixels/iu.test(why)
    ? `${name} isn't a picture the site can show: it could not be read as one.`
    : why.replaceAll(/\/\S*\/manage-drop-[^/]+\//gu, "");

const stale = (error: unknown): error is StaleError => error instanceof StaleError;

/**
 * After a page's record is put back as live has it, its ticked list starts again from it: the
 * pictures live has are ticked, so one unticked since stays on the page, and one ticked since,
 * which the undo took off the page, isn't put up again by itself.
 */
const tickAsLive = (file: string): void => {
  if (basename(file) !== RECORD_NAME) return;
  try {
    dropTicked(dirname(file).split(sep).join("/"));
  } catch {
    // Not an item's record (a file of that name elsewhere): it has no list.
  }
};

/** The local settings' place, which the held edits are kept beside. */
const localFile = (): string => join(localDir(), "settings.yaml");

/** Forgets what this machine keeps for a page that is gone: its ticked pictures, its held edits. */
const forget = (folder: string): void => {
  dropHeld(localFile(), pathOfFolder(folder));
  try {
    dropTicked(pathOfFolder(folder));
  } catch {
    // Not an item's folder: it has no ticked list.
  }
};

export const siteApiOf = (ctx: SiteContext) => {
  const all = (): string[] => pageFolders(ctx.content);
  const root = ctx.root ?? resolve(ctx.content, "../../../..");
  const saves = saveLog(ctx.saves);
  // What Changes takes away from this machine waits here, so History can put it back.
  const trash = join(dirname(ctx.saves), "trash");
  /** Notes the files an undo took away, by page, once some went into the trash. */
  const noteTrashed = (page: PageChanges | undefined, name: string, what: string): void => {
    if (existsSync(join(trash, name))) saves.deleted(page?.folder ?? "", what, name);
  };
  const site: PublishContext = {
    run: ctx.run ?? runnerIn(root),
    root,
    content: ctx.content,
    prefix: relative(root, ctx.content).split(sep).join("/"),
    get host() {
      return ctx.host();
    },
    staged: ctx.staged,
    checks: (folder) => pageChecks(ctx.content, folder, all()),
    ours: saves.ours,
  };
  let publishing: Publishing = { state: "idle" };
  /** For each pull request, the last step main was fetched for: merged, then live. */
  const fetchedFor = new Map<number, "merged" | "live">();
  return (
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
        (c) => {
          const asked = c.req.valid("json");
          const made = newEntry(ctx.content, asked);
          if (made.ok) saves.made(made.folder, asked.title);
          return c.json(made);
        },
      )
      .post(
        "/new/folder",
        checked("json", z.strictObject({ path: z.string().min(1) })),
        async (c) => {
          const { path } = c.req.valid("json");
          if (!statSync(path, { throwIfNoEntry: false })?.isDirectory())
            throw new InputError(`no folder at ${path}`);
          return c.json(albumFrom(await readFolder(path)));
        },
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
          const made = duplicateEntry(ctx.content, at, title, slug);
          if (made.ok) saves.made(made.folder, title);
          return c.json(made);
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
          z.strictObject({
            address: siteAddress,
            slug: z.string().min(1),
            stamp: z.string().min(1),
          }),
        ),
        (c) => {
          const { address: at, slug, stamp } = c.req.valid("json");
          // Its ticked pictures and the edits it holds go with it to its new address.
          return carriedOut(c, () =>
            renameEntry(ctx.content, at, slug, stamp, (from, to) => {
              saves.add(to, [`Renamed from ${from.slice(from.lastIndexOf("/") + 1)}`]);
              moveTicked(pathOfFolder(from), pathOfFolder(to));
              moveHeld(localFile(), pathOfFolder(from), pathOfFolder(to));
              ctx.moved?.(pathOfFolder(from), pathOfFolder(to));
            }),
          );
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
          // Its folder goes into the trash first, with a line in Activity that puts it back, as
          // a new page deleted from Changes does. The lists kept for it on this machine go too.
          const name = trashName();
          return carriedOut(c, () =>
            deleteEntry(ctx.content, at, stamp, join(trash, name), (folder, title) => {
              saves.deleted(folder, title, name);
              forget(folder);
              ctx.gone?.(pathOfFolder(folder));
            }),
          );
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
            const page = duplicateRow(ctx.content, at, stamp, row);
            saves.add(page.folder, [`Row ${row + 1} copied`]);
            return c.json(page);
          } catch (error) {
            if (!(error instanceof StaleError)) throw error;
            return c.json({ error: error.message, page: readPage(ctx.content, at) }, 409);
          }
        },
      )
      // The names other pages keep, which a field picks from: Toolkit's gear, and the site's
      // pictures, each by its key.
      .get("/names", (c) =>
        c.json({
          toolkit: toolkitNamesIn(ctx.content),
          pictures: pictureKeysIn(ctx.content).map((k) => [k, k]),
        }),
      )
      .get("/check", checked("query", z.object({ address: z.string().min(1) })), async (c) =>
        c.json(ctx.check ? await ctx.check(c.req.valid("query").address) : { ok: true }),
      )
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
            const wrote = writeSettings(ctx.content, stamp, edits);
            saves.site(edits.map((e) => `Site settings: ${e.path.join(" › ")}`));
            return c.json(wrote);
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
            const changed = changeLabel(ctx.content, stamp, list, change);
            saves.site([`Labels: ${list}`]);
            return c.json(changed);
          } catch (error) {
            if (!(error instanceof StaleError)) throw error;
            return c.json({ error: error.message, labels: labelsIn(ctx.content) }, 409);
          }
        },
      )
      // One picture dropped on its place on a page (a talk's, a post's): staged into the page's
      // media, its number and what it lacks given back for the page's facts to name it by.
      // The file is the request's body, written to disk as it arrives: a film runs to gigabytes.
      .post("/stage", async (c) => {
        refuseInDev("staging a picture");
        const address = c.req.query("address");
        const name = basename(c.req.query("name") ?? "");
        const body = c.req.raw.body;
        if (!address || !name || name === "." || name === ".." || !body)
          throw new InputError(
            "a picture to stage needs the page's address, its name and its file",
          );
        const page = readPage(ctx.content, address);
        if (page.file === undefined) throw new InputError(`${address} has no page.yaml`);
        const dir = mkdtempSync(join(tmpdir(), "manage-drop-"));
        try {
          const at = join(dir, name);
          await pipeline(Readable.fromWeb(body as NodeStream), createWriteStream(at));
          return c.json(await stageFile(folderOfDoc(page.file), at));
        } catch (error) {
          // Said of the file the person dropped, not of the copy here or the tools that read it.
          if (!(error instanceof InputError)) throw error;
          throw new InputError(dropRefusal(name, error.message));
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      })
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
            const cook = writeCook(ctx.content, address, stamp, text);
            saves.add(dirname(cook.file), [cook.which === "recipe" ? "Recipe" : "Guide"]);
            return c.json(cook);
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
            // The rows as they were, so a row taken out is named by its kind.
            const was = readPage(ctx.content, address);
            const page = writePage(ctx.content, address, stamp, edits);
            const body = "doc" in was && Array.isArray(was.doc["body"]) ? was.doc["body"] : [];
            saves.add(page.folder, editNames(page.kind, body, edits));
            return c.json(page);
          } catch (error) {
            if (!stale(error)) throw error;
            return c.json({ error: error.message, page: readPage(ctx.content, address) }, 409);
          }
        },
      )
      // A page's pictures whose web copies wait here for Publish, by their numbers.
      .get("/staged", async (c) =>
        c.json({ numbers: await stagedNumbers(site.staged, c.req.query("page") ?? "") }),
      )
      .get("/changes", async (c) => {
        const plan = await planPublish(site, all);
        return c.json({
          ...plan,
          staged: (await stagedIn(site.staged)).length,
          held: heldPages(ctx.content, ctx.held?.() ?? {}),
        });
      })
      .post(
        "/changes/undo",
        checked(
          "json",
          z.strictObject({
            file: z.string().min(1),
            stamp: z.string().min(1).optional(),
            path: z.array(z.string().min(1)).min(1).optional(),
            said: SAID_KEY.optional(),
          }),
        ),
        async (c) => {
          const { file, stamp, path, said } = c.req.valid("json");
          try {
            if (said) {
              if (!stamp) throw new InputError("a change's undo needs the file's stamp");
              undoSaid(ctx.content, file, stamp, await liveText(site, file), said);
            } else if (path) {
              if (!stamp) throw new InputError("a field's undo needs the file's stamp");
              await undoField(site, file, stamp, path);
            } else {
              const page = (await changesOf(site)).find((p) =>
                p.files.some((f) => f.file === file),
              );
              const name = trashName();
              await undoFile(site, file, stamp, join(trash, name));
              tickAsLive(file);
              noteTrashed(page, name, `${basename(file)} · ${page?.title ?? file}`);
            }
          } catch (error) {
            if (!stale(error)) throw error;
            return c.json({ error: error.message }, 409);
          }
          return c.json(await changesOf(site));
        },
      )
      .post(
        "/changes/undo-all",
        checked(
          "json",
          z.strictObject({
            files: z
              .array(z.strictObject({ file: z.string().min(1), stamp: z.string().optional() }))
              .min(1),
          }),
        ),
        async (c) => {
          // Every file is checked first, so a clash leaves every file as it was.
          const pages = await changesOf(site);
          const now = new Map(pages.flatMap((p) => p.files.map((f) => [f.file, f.stamp] as const)));
          const { files } = c.req.valid("json");
          const moved = files.filter((f) => !now.has(f.file) || now.get(f.file) !== f.stamp);
          if (moved.length)
            return c.json(
              { error: `${moved.map((f) => f.file).join(", ")} changed since Changes was read` },
              409,
            );
          // Each page's new files go into the trash together, so each page can be put back.
          try {
            for (const page of pages) {
              const name = trashName();
              try {
                for (const f of files.filter((g) => page.files.some((h) => h.file === g.file))) {
                  // oxlint-disable-next-line no-await-in-loop -- one file at a time
                  await undoFile(site, f.file, f.stamp, join(trash, name));
                  tickAsLive(f.file);
                }
              } finally {
                // What went before a file moved is noted, so History can put it back.
                noteTrashed(page, name, page.title);
              }
            }
          } catch (error) {
            // A file written between the check and its undo: the rest stay, said as moved.
            if (!stale(error)) throw error;
            return c.json({ error: error.message }, 409);
          }
          return c.json(await changesOf(site));
        },
      )
      .post(
        "/changes/delete-page",
        checked(
          "json",
          z.strictObject({
            folder: z.string().min(1),
            files: z
              .array(z.strictObject({ file: z.string().min(1), stamp: z.string().optional() }))
              .min(1),
          }),
        ),
        async (c) => {
          const { folder, files } = c.req.valid("json");
          const page = (await changesOf(site)).find((p) => p.folder === folder);
          // The page as Changes showed it, every file at the version it showed, or nothing.
          const now = new Map((page?.files ?? []).map((f) => [f.file, f.stamp] as const));
          const moved =
            now.size !== files.length ||
            files.some((f) => !now.has(f.file) || now.get(f.file) !== f.stamp);
          if (!page || moved)
            return c.json({ error: `${folder} changed since Changes was read` }, 409);
          const name = trashName();
          await deletePage(site, folder, join(trash, name));
          saves.deleted(folder, page.title, name);
          forget(folder);
          ctx.gone?.(pathOfFolder(folder));
          return c.json(await changesOf(site));
        },
      )
      .post(
        "/changes/put-back",
        checked("json", z.strictObject({ trash: z.string().min(1) })),
        (c) => {
          const { trash: name } = c.req.valid("json");
          putBack(ctx.content, trash, name);
          saves.putBack(name);
          return c.json({ put: true });
        },
      )
      .get("/publish", (c) => c.json(publishing))
      .post(
        "/publish",
        checked(
          "json",
          z.strictObject({
            // The files Changes showed, at the versions it showed: Publish sends these or nothing.
            files: z
              .array(
                z.strictObject({ file: z.string().min(1), stamp: z.string().min(1).optional() }),
              )
              .optional(),
          }),
        ),
        (c) => {
          if (publishing.state === "running")
            return c.json({ error: "Publish is already running" }, 409);
          refuseInDev("publishing");
          publishing = { state: "running", step: "Checking" };
          void publish(
            site,
            all,
            {
              by: "site manager: publish",
              progress: (done, total, label) => {
                publishing = {
                  state: "running",
                  step: total ? `Uploading ${done} of ${total}` : label,
                };
              },
            },
            c.req.valid("json").files,
          ).then(
            (published) => {
              // The run worked whatever History can note of it: a line that can't be written is
              // said beside the result, never thrown where nothing would catch it.
              let unlogged: string | undefined;
              try {
                saves.published(published.folders, published.title, published.url, published.blobs);
              } catch (error) {
                unlogged = error instanceof Error ? error.message : String(error);
              }
              publishing = { state: "done", published, ...(unlogged ? { unlogged } : {}) };
              return publishing;
            },
            // Publish throws only errors of its own and git's, each with words to show.
            (error: Error) => {
              publishing = { state: "failed", message: error.message };
            },
          );
          return c.json(publishing, 202);
        },
      )
      // A finished run's result, seen: Changes and Publish show what differs now. A run still
      // going is left alone.
      .post("/publish/clear", (c) => {
        if (publishing.state !== "running") publishing = { state: "idle" };
        return c.json(publishing);
      })
      // A Publish that went live, taken back: first what goes back, then the pull request.
      .get("/publish/take-back/:number", (c) => {
        const number = Number(c.req.param("number"));
        if (!Number.isInteger(number) || number < 1)
          throw new InputError("a pull request's number");
        return answered(c, () => takeBackPlan(site, number));
      })
      .post(
        "/publish/take-back",
        checked("json", z.strictObject({ number: z.number().int().positive() })),
        (c) =>
          answered(c, async () => {
            const back = await takeBack(site, c.req.valid("json").number);
            saves.tookBack(back.folders, back.title, back.url);
            return back;
          }),
      )
      .get("/published/:number", async (c) => {
        const number = Number(c.req.param("number"));
        if (!Number.isInteger(number) || number < 1)
          throw new InputError("a pull request's number");
        return answered(c, async () => {
          const standing = await standingOf(site, number);
          // Merged: what differs from live is read against the new main, fetched once for it, and
          // again once it is live. One that fails is no matter: Publish fetches main before it runs.
          const step =
            standing.state === "merged" ? (standing.live ? "live" : "merged") : undefined;
          if (step && fetchedFor.get(number) !== step) {
            fetchedFor.set(number, step);
            await Promise.allSettled([must(site.run, "git", ["fetch", "--quiet", "origin", MAIN])]);
          }
          return standing;
        });
      })
      // Bringing this copy up to date with main: where it stands, then the button's run.
      .get("/catch-up", (c) => answered(c, () => catchUp(site)))
      .post("/catch-up", (c) => answered(c, () => catchUp(site, { write: true, fetch: true })))
      .get("/needs", (c) => c.json(needsOf(ctx.content, all())))
      .get("/needs/pages", (c) => c.json(needsPages(ctx.content, all())))
      .get("/activity", (c) => {
        const titles = new Map(pagesIn(ctx.content).map((p) => [p.address, p.title]));
        return c.json(
          activityOf(ctx.content, saves, all()).map((h) => {
            // A page deleted, and not put back, has nowhere to open.
            if (h.folder === undefined || (h.kind === "deleted" && h.trash)) return h;
            const address = shownAt(h.folder);
            return Object.assign({}, h, { address, title: titles.get(address) ?? address });
          }),
        );
      })
      .get("/history", checked("query", z.object({ address: z.string().min(1) })), async (c) => {
        const page = readPage(ctx.content, c.req.valid("query").address);
        if (page.file === undefined) return c.json([]);
        return c.json(await historyOf(site, saves, folderOfDoc(page.file)));
      })
      .route("/", entriesApiOf(ctx))
  );
};
