// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album routes: the albums for the drop-down, one album, its merged media, a cloud picture's
 * thumbnail, the local settings file, and each page's picture edits held for Publish. Mounted beside the rest of the API.
 *
 * @module
 */

import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { z } from "zod";
import { galleriesIn } from "../../catalog/links.ts";
import { allItems } from "../../catalog/items.ts";
import { albumFactsFor } from "../../catalog/album-gear.ts";
import { acceptGear, gearToSuggest } from "../../catalog/gear.ts";
import { acceptTag, isPlainName, isPlainTag, readTagLists } from "../../catalog/labels.ts";
import { itemOf, readableRecords, readRecord } from "../../catalog/records.ts";
import {
  printsOf,
  readTicked,
  type TickedEntry,
  type TickedList,
  tickedStamp,
  writeTicked,
} from "../../sync/ticked.ts";
import { clientFromEnv } from "../../shared/client.ts";
import { storageFromEnv } from "../../storage.ts";
import { albumPath, albumWord, type AppContext, checked } from "../server.ts";
import { albumTitleOf, type Cloud, listAlbums, treeOf } from "./list.ts";
import { InputError, type Job } from "../../shared/job.ts";
import { attentionOf } from "./attention.ts";
import { heldCounts, heldEditSchema, heldEditsOf, readHeld, writeHeld } from "./held.ts";
import { readLocal, stampOf, writeLocal } from "./local.ts";
import { moveOldSettings, waitingMove } from "./migrate.ts";
import { albumMedia } from "./media.ts";
import { sharedReads } from "./reads.ts";
import { cloudThumb, type ThumbSources } from "./thumbs.ts";

/** Why words can't go in a list of the site's. */
const NOT_PLAIN = "one line of words, with no empty part and no space at either end";
import type { AlbumId } from "./types.ts";

/** The media host's addresses, when this machine names one; none where it names none. */
export const filmUrlOf = (
  sources: Pick<ThumbSources, "media">,
): ((key: string) => string) | undefined => {
  try {
    const media = sources.media();
    return (key) => media.url(key);
  } catch {
    // No media host here (such as in CI): films show their poster.
    return undefined;
  }
};

/** A ticked picture as the page names it. */
const entrySchema = z.strictObject({
  fingerprint: z.string().min(1).optional(),
  name: z.string().min(1),
  file: z.string().min(1).optional(),
});

/** An album's record as last read (the same object until it changes), or none. */
const recordOr = (album: string): unknown => {
  try {
    return readRecord(album);
  } catch {
    return undefined;
  }
};

/** The album routes, by themselves, so the page's client knows their types. */
export const albumApiOf = (ctx: AppContext) => {
  /** An item's ticked list; a client gallery's first is started from the photos it has. */
  const seedOf = async (album: string): Promise<(() => TickedEntry[]) | undefined> => {
    const item = itemOf(album);
    if (item.kind !== "gallery") return undefined;
    const gallery = await ctx.scanner.gallery(item.slug);
    return () =>
      (gallery?.photos ?? []).map((p) =>
        Object.assign(p.fp ? { fingerprint: p.fp } : {}, { name: p.file }),
      );
  };
  const tickedNow = async (album: string): Promise<TickedList> =>
    readTicked(itemOf(album).path, await seedOf(album));
  /**
   * How many pictures of each album needed Mark when its media was last read, apart for Dev: its
   * galleries are other ones.
   */
  const attention = attentionOf(ctx.localFile);
  const attentionNow = () => attention.of(ctx.mode.dev);
  const readMedia = sharedReads<Awaited<ReturnType<typeof albumMedia>>>();
  /** An album's media as its screen reads it, under a job when it is asked for by the page. */
  const mediaOf = (album: AlbumId, job: Job): ReturnType<typeof albumMedia> =>
    albumMedia(
      ctx.scanner,
      readLocal(ctx.localFile),
      album,
      {
        records: readableRecords().records,
        gallery: ctx.scanner.gallery,
        url: filmUrlOf(thumbs()),
      },
      job,
      heldEditsOf(readHeld(ctx.localFile, album).held),
    );
  /**
   * Counts what needs Mark in the albums not counted yet, one at a time, so the list shows a
   * number for an album before it is first opened. One pass at a time; an album that can't be
   * read (a drive unplugged) is passed over and tried again at the next pass.
   */
  let counting: Promise<void> | undefined;
  const countRest = (): void => {
    if (!ctx.countUnopened || counting) return;
    const dev = ctx.mode.dev;
    const rest = (Object.keys(readLocal(ctx.localFile).albums) as AlbumId[]).filter(
      (album) => !attention.of(dev).has(album),
    );
    if (!rest.length) return;
    counting = (async () => {
      /* oxlint-disable no-await-in-loop -- one album at a time, behind whatever the page asks */
      for (const album of rest)
        try {
          attention.set(dev, album, (await mediaOf(album, {})).attention);
        } catch {
          // Passed over: counted when it is opened, or at the next pass.
        }
      /* oxlint-enable no-await-in-loop */
      counting = undefined;
      ctx.jobs.tell({ type: "library" });
    })();
  };
  /**
   * The fingerprints of the files in each item's folders, as its media was last read: a tick or
   * an untick is of the pictures that read showed.
   */
  const here = new Map<string, ReadonlySet<string>>();
  /** How many times the library's folders have changed: a read from before is out of date. */
  let heard = 0;
  ctx.jobs.listen((news) => {
    if (news.type !== "job") heard += 1;
  });
  const cloud = async (): Promise<Cloud> => {
    let galleries: string[] = [];
    const problems: string[] = [];
    try {
      galleries = await galleriesIn(clientFromEnv(ctx.mode.dev));
    } catch (error) {
      problems.push(`The client galleries can't be listed: ${(error as Error).message}`);
    }
    const { records, broken } = readableRecords();
    for (const b of broken) problems.push(`${b.path}: ${b.reason}`);
    return {
      records,
      items: allItems(),
      galleries,
      gallery: ctx.scanner.gallery,
      attention: attentionNow(),
      problems,
    };
  };
  const thumbs = (): ThumbSources => ({
    records: readableRecords().records,
    media: () => storageFromEnv(),
    client: () => clientFromEnv(ctx.mode.dev).storage,
    ...ctx.thumbs,
  });
  const id = z.object({ id: albumWord });
  /** Whether the old folder settings still wait to move, and for which folders. */
  const waiting = () =>
    ctx.envFile === undefined ? undefined : waitingMove(ctx.envFile, ctx.localFile);
  return (
    new Hono()
      .get("/albums", async (c) => {
        const listed = await listAlbums(readLocal(ctx.localFile), await cloud());
        countRest();
        return c.json(listed);
      })
      // The pictures ticked to go up: an album or gallery with no list starts with what it has.
      .get("/albums/ticked", checked("query", z.strictObject({ album: albumPath })), async (c) =>
        c.json(await tickedNow(c.req.valid("query").album)),
      )
      .post(
        "/albums/ticked",
        checked(
          "json",
          z.strictObject({
            album: albumPath,
            // The stamp the ticks were made over: another tab's write since is a 409.
            stamp: z.string(),
            on: z.array(entrySchema).max(10_000).default([]),
            off: z.array(entrySchema).max(10_000).default([]),
          }),
        ),
        async (c) => {
          const { album, stamp, on, off } = c.req.valid("json");
          // A list is kept only for a page the site has; a client gallery's starts before its
          // first send, so it has none to look for.
          const item = itemOf(album);
          if (item.kind !== "gallery" && !allItems().some((f) => f.item.path === item.path))
            throw new InputError(`${item.path} isn't a page of the site`);
          // A gallery's first list starts from its photos, so the write is made over those.
          const wrote = writeTicked(item.path, { on, off }, stamp, {
            seed: await seedOf(album),
            here: here.get(item.path),
          });
          if (wrote.kept) return c.json({ stamp: wrote.stamp });
          return c.json(
            { error: "changed since you looked", stamp: wrote.now.stamp, ticked: wrote.now.ticked },
            409,
          );
        },
      )
      // What the album's pictures on the site were taken with, beside the facts that say otherwise.
      .get("/albums/gear", checked("query", id), (c) => {
        const album = c.req.valid("query").id;
        if (itemOf(album).kind !== "album") return c.json({});
        const facts = albumFactsFor(album, readRecord(album)?.files ?? []);
        return c.json({ ...facts?.changed, ...facts?.guesses });
      })
      // What the album's pictures would add outside its page, as suggestions: tags the site's
      // lists lack (held off its record until accepted) and gear Toolkit lacks.
      .get("/albums/suggest", checked("query", id), (c) => {
        const album = c.req.valid("query").id;
        const gear =
          itemOf(album).kind === "album" ? gearToSuggest(readRecord(album)?.files ?? []) : [];
        return c.json({ gear, lists: readTagLists() });
      })
      .post(
        "/albums/suggest/tag",
        checked(
          "json",
          z.strictObject({
            tag: z
              .string()
              .regex(/^(who|what|scene)\|/, "a tag is who|name, what|name or scene|name")
              .refine((t) => isPlainTag(t.slice(t.indexOf("|") + 1)), NOT_PLAIN),
          }),
        ),
        (c) => c.json({ added: acceptTag(c.req.valid("json").tag) }),
      )
      .post(
        "/albums/suggest/gear",
        checked(
          "json",
          z.strictObject({
            kind: z.enum(["camera", "lens"]),
            name: z.string().refine(isPlainName, NOT_PLAIN),
          }),
        ),
        (c) => {
          const { kind, name } = c.req.valid("json");
          const added = acceptGear(kind, name);
          if (!added?.to)
            throw new InputError(`Toolkit has no group for ${name}: add it on Toolkit's page`);
          return c.json(added);
        },
      )
      .get("/albums/tree", checked("query", z.object({ path: z.string().min(1) })), (c) => {
        const local = readLocal(ctx.localFile);
        const { path } = c.req.valid("query");
        // Only a folder attached to an album is listed: the page can't walk the disk.
        if (!Object.values(local.albums).some((own) => own.some((f) => f.path === path)))
          throw new InputError(`${path} is attached to no album`);
        return c.json(treeOf(local, path));
      })
      // One read of an album at a time, however many parts of the page ask for it.
      .get("/albums/media", checked("query", id), async (c) => {
        const album = c.req.valid("query").id;
        const { dev } = ctx.mode;
        const held = readHeld(ctx.localFile, album);
        const { attention: needs, ...media } = await readMedia(
          album,
          [
            ctx.mode.dev,
            stampOf(ctx.localFile),
            held.version,
            tickedStamp(itemOf(album).path),
            recordOr(album),
            heard,
          ],
          (signal) =>
            ctx.jobs.run(`Loading ${albumTitleOf(album)}`, (job) => mediaOf(album, job), signal),
          c.req.raw.signal,
        );
        attention.set(dev, album, needs);
        here.set(itemOf(album).path, printsOf(media.pictures.filter((p) => p.where !== "cloud")));
        return c.json(media);
      })
      .get(
        "/albums/thumb",
        checked("query", z.object({ album: z.string().min(1), entry: z.string().min(1) })),
        async (c) => {
          const thumb = await cloudThumb(c.req.valid("query"), thumbs());
          const tag = `"${thumb.file.slice(thumb.file.lastIndexOf("/") + 1)}"`;
          if (c.req.header("if-none-match") === tag) return c.body(null, 304);
          return c.body(Readable.toWeb(createReadStream(thumb.file)) as ReadableStream, 200, {
            "Content-Type": thumb.type,
            "Cache-Control": "private, no-cache",
            ETag: tag,
            "Content-Length": String(statSync(thumb.file).size),
          });
        },
      )
      // How many edits each album holds, as the site's Changes counts them.
      .get("/held/all", (c) => c.json(heldCounts(ctx.localFile)))
      .get("/held", checked("query", z.strictObject({ album: albumPath })), (c) => {
        return c.json(readHeld(ctx.localFile, c.req.valid("query").album));
      })
      .put(
        "/held",
        checked(
          "json",
          z.strictObject({
            album: albumPath,
            // Each edit as a sync will read it: one it couldn't read is passed over here, as the
            // read passes over it, so a list kept by an older version can still be saved again.
            held: z.array(z.unknown()).max(5000),
            carried: z.array(z.record(z.string(), z.unknown())).max(5000),
            // The version the edits were made over: another tab's write since is a 409.
            over: z.string(),
          }),
        ),
        (c) => {
          const { album, carried, over, held: sent } = c.req.valid("json");
          const held = sent.filter(
            (h) => z.looseObject({ edit: heldEditSchema }).safeParse(h).success,
          );
          const wrote = writeHeld(ctx.localFile, album, { held, carried }, over);
          if (!wrote.kept) return c.json(wrote.now, 409);
          // How many were passed over, so the page can say an edit wasn't kept.
          const passed = sent.length - held.length;
          return c.json(passed ? { ...wrote, passed } : wrote);
        },
      )
      .get("/local", (c) => {
        const waits = waiting();
        return c.json({
          local: readLocal(ctx.localFile),
          stamp: stampOf(ctx.localFile),
          waits: waits ? [...waits.missing] : null,
        });
      })
      .put(
        "/local",
        checked("json", z.strictObject({ local: z.unknown(), stamp: z.string() })),
        (c) => {
          // Saving now would make the settings file, and the old ones would never move.
          if (waiting())
            throw new InputError(
              "the folder settings in .env haven't moved yet: plug in the folders they name, or move without them, first",
            );
          const { local, stamp } = c.req.valid("json");
          const saved = writeLocal(local, stamp, ctx.localFile);
          ctx.onLocal?.(saved);
          ctx.jobs.tell({ type: "library" });
          return c.json({ local: saved, stamp: stampOf(ctx.localFile) });
        },
      )
      .post("/local/move", checked("json", z.strictObject({ without: z.boolean() })), (c) => {
        const moved =
          ctx.envFile === undefined
            ? undefined
            : moveOldSettings(ctx.envFile, ctx.localFile, { without: c.req.valid("json").without });
        if (!moved) throw new InputError("there are no old folder settings to move");
        if (!moved.moved)
          throw new InputError(
            `these folders aren't here yet: ${moved.missing.join(", ")}. Plug them in, or move without them`,
          );
        ctx.onLocal?.(moved.local);
        ctx.jobs.tell({ type: "library" });
        return c.json({ dropped: [...moved.dropped], report: moved.report });
      })
  );
};
