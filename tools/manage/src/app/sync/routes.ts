// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album column's routes: an album's Sync (its preview in four lists, then the run), making,
 * renaming, switching and deleting albums, their details, and a client gallery's links. Every job
 * that changes something is previewed first and run by its kept preview, through the one run route.
 *
 * Syncs change records in this repo, never git: Changes lists them until they are published.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { galleriesIn, linkGallery, listLinks, revokeLink } from "../../catalog/links.ts";
import { readableRecords, recordsBeside } from "../../catalog/records.ts";
import { NEW_KINDS } from "../../catalog/new.ts";
import { TAG_MODES } from "../../catalog/set.ts";
import { clientFromEnv } from "../../shared/client.ts";
import { InputError } from "../../shared/job.ts";
import { readWaiting } from "../cloud-edit/waiting.ts";
import { editSchema } from "../edits.ts";
import type { FileEdit } from "../../meta/edit.ts";
import { readDrafts } from "../page/drafts.ts";
import { heldEditsOf, readHeld } from "../albums/held.ts";
import { keptBeside, readLocal } from "../albums/local.ts";
import { saveLog } from "../../site/history.ts";
import { albumWord, type AppContext, checked } from "../server.ts";
import { deleteAlbum, newAlbum, setDetails } from "./albums.ts";
import { keeperOf } from "./keep.ts";
import { planAlbum, runAlbum } from "./plan.ts";

/** A folder as the page attaches it. */
const folderSchema = z.strictObject({ path: z.string().min(1) });

/** The kinds a new album can be: an item's, or a client gallery. */
export const ALBUM_KINDS = ["gallery", ...NEW_KINDS] as const;

/** The album column's routes, mounted beside the rest of the API. */
export const syncApiOf = (ctx: AppContext) => {
  const { preview, routes } = keeperOf(ctx);
  /**
   * The client galleries in the bucket. A bucket that can't be listed stops the job: a new
   * gallery could take a client's name, and a delete would only forget a gallery that stays live.
   */
  const galleries = async (): Promise<string[]> => {
    try {
      return await galleriesIn(clientFromEnv(ctx.mode.dev));
    } catch (e) {
      throw new InputError(`the client galleries can't be listed: ${(e as Error).message}`);
    }
  };
  /** Tells the page an album changed, so the drop-down and the album are read again. */
  const told = (folders: readonly string[] = []): void => {
    ctx.forgetGalleries?.();
    ctx.jobs.tell({ type: "library" });
    for (const folder of folders) ctx.jobs.tell({ type: "changed", folder });
  };
  const id = z.strictObject({ id: albumWord });
  return new Hono()
    .route("/", routes)
    .post(
      "/album-sync/preview",
      checked(
        "json",
        z.strictObject({
          album: albumWord,
          leave: z.array(z.string()).optional(),
          stay: z.array(z.string()).optional(),
          tagsMode: z.enum(TAG_MODES).optional(),
          allowGaps: z.boolean().optional(),
          force: z.boolean().optional(),
          sendWaiting: z.array(z.string()).optional(),
          held: z.array(editSchema).optional(),
          dropped: z.array(editSchema).optional(),
        }),
      ),
      async (c) => {
        const { album, held, dropped, ...asked } = c.req.valid("json");
        // Edits from the old media window lay a gallery's page out once it is converted: a Send
        // before then would leave them out.
        if (readDrafts(ctx.localFile)[album])
          throw new InputError(
            "layout edits from the old media window wait for this gallery: convert its page in the panel first",
          );
        // Held edits only lay facts over the pictures read: no file is read or written for them.
        // Asked without them, the ones this machine keeps for Publish count: a sync never puts
        // back older words from the files over words typed and not yet saved.
        const waitingHeld = held ?? heldEditsOf(readHeld(ctx.localFile, album).held);
        const input = {
          ...asked,
          ...(waitingHeld.length ? { held: waitingHeld as FileEdit[] } : {}),
          ...(dropped?.length ? { dropped: dropped as FileEdit[] } : {}),
          waiting: readWaiting(ctx.localFile, album),
        };
        const local = readLocal(ctx.localFile);
        // A broken record of another album stops only that album's sync, never this one's.
        const side = { records: recordsBeside(album), gallery: ctx.scanner.gallery };
        const {
          id: kept,
          title,
          dev,
          found,
        } = await preview(
          c.req.raw.signal,
          `Sync ${album.slice(album.lastIndexOf("/") + 1)}`,
          (job) => planAlbum(ctx.scanner, local, album, side, input, job),
          async (job, planned, begin) => {
            const done = await runAlbum(planned, { ...job, begin });
            told((local.albums[album] ?? []).map((f) => f.path));
            return done;
          },
          undefined,
          `album ${album}`,
        );
        return c.json({ id: kept, title, dev, sync: found.view });
      },
    )
    .post(
      "/albums/new",
      checked(
        "json",
        z.strictObject({
          kind: z.enum(ALBUM_KINDS as unknown as [string, ...string[]]),
          title: z.string(),
          name: z.string().optional(),
          draft: z.boolean().optional(),
          type: z.string().optional(),
          region: z.string().optional(),
          folders: z.array(folderSchema).optional(),
        }),
      ),
      async (c) => {
        const asked = c.req.valid("json");
        // The galleries there are now, at the preview and again at the run: one made in between
        // is not written over.
        const taken = async (): Promise<string[]> =>
          asked.kind === "gallery" ? await galleries() : [];
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `New ${asked.kind === "gallery" ? "client gallery" : asked.kind}: ${asked.title.trim()}`,
          async (job) => newAlbum(asked, ctx.localFile, await taken(), job),
          async (job) => {
            const made = await newAlbum(asked, ctx.localFile, await taken(), job);
            told();
            return made;
          },
        );
        return c.json({ ...head, made: found });
      },
    )
    .post(
      "/albums/details",
      checked(
        "json",
        z.strictObject({
          id: albumWord,
          set: z.strictObject({
            title: z.string().optional(),
            summary: z.string().optional(),
            cover: z.number().int().positive().optional(),
            order: z.string().optional(),
          }),
        }),
      ),
      async (c) => {
        const { id: album, set } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Change ${album}`,
          async (job) => setDetails(album, set, job),
          async (job) => {
            const changed = setDetails(album, set, job);
            told();
            return changed;
          },
        );
        return c.json({ ...head, changed: found });
      },
    )
    .post("/albums/delete", checked("json", id), async (c) => {
      const album = c.req.valid("json").id;
      const local = readLocal(ctx.localFile);
      const gallery = album.startsWith("studio/clients/");
      // Whether it is on the site, asked at the preview and again at the run. A record that can't
      // be read is still one to delete; another album's broken record is none of this one's.
      const onSite = async (): Promise<boolean> => {
        if (gallery) return (await galleries()).includes(album.slice("studio/clients/".length));
        const { records, broken } = readableRecords();
        return [...records, ...broken].some((r) => r.path === album);
      };
      if (!(await onSite()) && !local.albums[album]) throw new InputError(`${album} is no album`);
      const { found, ...head } = await preview(
        c.req.raw.signal,
        `Delete ${album}`,
        async (job) => deleteAlbum(album, await onSite(), ctx.localFile, job),
        async (job) => {
          const gone = await deleteAlbum(album, await onSite(), ctx.localFile, {
            ...job,
            confirm: [album],
          });
          told();
          return gone;
        },
        album,
      );
      return c.json({ ...head, deleted: found });
    })
    .get("/links", checked("query", z.object({ path: z.string() })), async (c) =>
      c.json(
        await ctx.jobs.run("Loading links", (job) => listLinks(c.req.valid("query").path, job)),
      ),
    )
    .post(
      "/links/new",
      checked(
        "json",
        z.strictObject({
          path: z.string(),
          download: z.boolean().optional(),
          shareOne: z.boolean().optional(),
          shareSets: z.boolean().optional(),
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
          async (job) => {
            const made = await linkGallery(path, opts, job);
            // Activity says the link was made, by whom it is for.
            if (!job.dryRun)
              saveLog(keptBeside(ctx.localFile).saves).linked(
                path,
                opts.note || path.slice(path.lastIndexOf("/") + 1),
              );
            return made;
          },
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
    );
};
