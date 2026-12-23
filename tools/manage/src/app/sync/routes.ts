// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album column's routes: an album's Sync (its preview in four lists, then the run), making,
 * renaming, switching and deleting albums, their details, a client gallery's links, and the
 * records awaiting a deploy. Every job that changes something is previewed first and run by its
 * kept preview, through the one run route.
 *
 * Syncs change records in this repo, never git: the page lists the records awaiting a deploy
 * until the app is started again.
 *
 * @module
 */

import { Hono } from "hono";
import { z } from "zod";
import { galleriesIn, linkGallery, listLinks, revokeLink } from "../../catalog/links.ts";
import { allRecords } from "../../catalog/records.ts";
import { NEW_KINDS, projectTypes } from "../../catalog/new.ts";
import { TAG_MODES } from "../../catalog/set.ts";
import { clientFromEnv } from "../../shared/client.ts";
import { InputError } from "../../shared/job.ts";
import { readWaiting } from "../cloud-edit/waiting.ts";
import type { ItemResult } from "../../sync/send.ts";
import { readLocal } from "../albums/local.ts";
import { keepDraft, readDrafts } from "../page/routes.ts";
import { type AppContext, checked } from "../server.ts";
import { deleteAlbum, newAlbum, renameAlbum, setDetails, switchAlbum } from "./albums.ts";
import { keeperOf } from "./keep.ts";
import { planAlbum, runAlbum } from "./plan.ts";

/** A folder as the page attaches it. */
const folderSchema = z.strictObject({ path: z.string().min(1), select: z.string().optional() });

/** The kinds a new album can be: an item's, or a client gallery. */
export const ALBUM_KINDS = ["gallery", ...NEW_KINDS] as const;

/** The album column's routes, mounted beside the rest of the API. */
export const syncApiOf = (ctx: AppContext) => {
  const { preview, routes } = keeperOf(ctx);
  /** Records changed this launch: on the site once they are committed and deployed. */
  const awaiting = new Set<string>();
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
  const id = z.strictObject({ id: z.string().min(1) });
  return new Hono()
    .route("/", routes)
    .post(
      "/album-sync/preview",
      checked(
        "json",
        z.strictObject({
          album: z.string().min(1),
          leave: z.array(z.string()).optional(),
          stay: z.array(z.string()).optional(),
          tagsMode: z.enum(TAG_MODES).optional(),
          allowGaps: z.boolean().optional(),
          force: z.boolean().optional(),
          sendWaiting: z.array(z.string()).optional(),
        }),
      ),
      async (c) => {
        const { album, ...asked } = c.req.valid("json");
        // Only a client gallery's layout waits for its Sync; a site page's is written at once.
        const page = album.startsWith("studio/clients/")
          ? readDrafts(ctx.localFile)[album]
          : undefined;
        const input = {
          ...asked,
          waiting: readWaiting(ctx.localFile, album),
          ...(page ? { page } : {}),
        };
        const local = readLocal(ctx.localFile);
        const side = { records: allRecords(), gallery: ctx.scanner.gallery };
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
            // Written, the page's edits are in it now, so they wait no more.
            // Only a client gallery's page waits here, and it lives in its folder, not this repo.
            const done = await runAlbum(planned, { ...job, begin }, () =>
              keepDraft(ctx.localFile, album, null),
            );
            for (const [i, p] of (planned.plan?.items ?? []).entries())
              if (p.kind === "item" && (done.sent[i] as ItemResult).written) awaiting.add(p.path);
            if (done.removed?.written && !album.startsWith("studio/clients/")) awaiting.add(album);
            told((local.albums[album] ?? []).map((f) => f.path));
            return done;
          },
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
          folders: z.array(folderSchema).optional(),
        }),
      ),
      async (c) => {
        const asked = c.req.valid("json");
        const taken = asked.kind === "gallery" ? await galleries() : [];
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `New ${asked.kind === "gallery" ? "client gallery" : asked.kind}: ${asked.title.trim()}`,
          (job) => newAlbum(asked, ctx.localFile, taken, job),
          async (job) => {
            const made = await newAlbum(asked, ctx.localFile, taken, job);
            if (made.made) awaiting.add(made.path);
            told();
            return made;
          },
        );
        return c.json({ ...head, made: found });
      },
    )
    .post(
      "/albums/rename",
      checked(
        "json",
        z.strictObject({
          id: z.string().min(1),
          title: z.string().optional(),
          name: z.string().optional(),
        }),
      ),
      async (c) => {
        const { id: album, ...asked } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `Rename ${album}`,
          async (job) => renameAlbum(album, asked, ctx.localFile, job),
          async (job) => {
            const changed = renameAlbum(album, asked, ctx.localFile, job);
            awaiting.delete(album);
            awaiting.add(changed.path);
            told();
            return changed;
          },
        );
        return c.json({ ...head, changed: found });
      },
    )
    .post(
      "/albums/switch",
      checked("json", z.strictObject({ id: z.string().min(1), draft: z.boolean() })),
      async (c) => {
        const { id: album, draft } = c.req.valid("json");
        const { found, ...head } = await preview(
          c.req.raw.signal,
          `${draft ? "Make a draft of" : "Put live"} ${album}`,
          async (job) => switchAlbum(album, draft, job),
          async (job) => {
            const changed = switchAlbum(album, draft, job);
            awaiting.add(changed.path);
            told();
            return changed;
          },
        );
        return c.json({ ...head, changed: found });
      },
    )
    .post(
      "/albums/details",
      checked(
        "json",
        z.strictObject({
          id: z.string().min(1),
          set: z.strictObject({
            title: z.string().optional(),
            summary: z.string().optional(),
            cover: z.number().int().positive().optional(),
            order: z.string().optional(),
            select: z.string().optional(),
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
            awaiting.add(changed.path);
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
      const cloud = gallery
        ? (await galleries()).includes(album.slice("studio/clients/".length))
        : allRecords().some((r) => r.path === album);
      if (!cloud && !local.albums[album]) throw new InputError(`${album} is no album`);
      const { found, ...head } = await preview(
        c.req.raw.signal,
        `Delete ${album}`,
        (job) => deleteAlbum(album, cloud, ctx.localFile, job),
        async (job) => {
          const gone = await deleteAlbum(album, cloud, ctx.localFile, { ...job, confirm: [album] });
          awaiting.delete(album);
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
    .get("/albums/kinds", (c) => c.json(ALBUM_KINDS))
    .get("/albums/project-types", (c) => c.json(projectTypes()))
    .get("/awaiting", (c) => c.json([...awaiting].toSorted()));
};
