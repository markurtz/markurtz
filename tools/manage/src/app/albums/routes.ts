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
import { defaultRule, ruleText } from "../../sync/select.ts";
import { clientFromEnv } from "../../shared/client.ts";
import { storageFromEnv } from "../../storage.ts";
import { type AppContext, checked } from "../server.ts";
import { albumTitleOf, type Cloud, listAlbums, treeOf } from "./list.ts";
import { InputError } from "../../shared/job.ts";
import { readHeld, writeHeld } from "./held.ts";
import { readLocal, stampOf, writeLocal } from "./local.ts";
import { moveOldSettings, waitingMove } from "./migrate.ts";
import { albumMedia } from "./media.ts";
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

/** The album routes, by themselves, so the page's client knows their types. */
export const albumApiOf = (ctx: AppContext) => {
  /**
   * How many pictures of each album needed Mark when its media was last read, apart for Dev: its
   * galleries are other ones.
   */
  const attention = { prod: new Map<AlbumId, number>(), dev: new Map<AlbumId, number>() };
  const attentionNow = () => (ctx.mode.dev ? attention.dev : attention.prod);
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
  const id = z.object({ id: z.string().min(1) });
  /** Whether the old folder settings still wait to move, and for which folders. */
  const waiting = () =>
    ctx.envFile === undefined ? undefined : waitingMove(ctx.envFile, ctx.localFile);
  return (
    new Hono()
      .get("/albums", async (c) =>
        c.json(await listAlbums(readLocal(ctx.localFile), await cloud())),
      )
      .get("/albums/rule", checked("query", id), (c) => {
        const album = c.req.valid("query").id;
        // A client gallery takes every photo of its folders: only an item's record has a rule.
        if (itemOf(album).kind === "gallery") return c.json({ gallery: true });
        const record = readableRecords().records.find((r) => r.path === album)?.record;
        // A page's first Stage makes its record: until then it takes the site's default.
        return c.json({
          gallery: false,
          recorded: record !== undefined,
          site: ruleText(defaultRule()),
          ...(record?.select === undefined ? {} : { select: record.select }),
        });
      })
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
      .get("/albums/media", checked("query", id), async (c) => {
        const album = c.req.valid("query").id;
        const local = readLocal(ctx.localFile);
        const counts = attentionNow();
        const { attention: needs, ...media } = await ctx.jobs.run(
          `Loading ${albumTitleOf(album)}`,
          (job) =>
            albumMedia(
              ctx.scanner,
              local,
              album,
              {
                records: readableRecords().records,
                gallery: ctx.scanner.gallery,
                url: filmUrlOf(thumbs()),
              },
              job,
            ),
          c.req.raw.signal,
        );
        counts.set(album, needs);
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
      .get("/held", checked("query", z.strictObject({ album: z.string().min(1) })), (c) =>
        c.json(readHeld(ctx.localFile, c.req.valid("query").album)),
      )
      .put(
        "/held",
        checked(
          "json",
          z.strictObject({
            album: z.string().min(1),
            held: z.array(z.record(z.string(), z.unknown())).max(5000),
            carried: z.array(z.record(z.string(), z.unknown())).max(5000),
            // The version the edits were made over: another tab's write since is a 409.
            over: z.string(),
          }),
        ),
        (c) => {
          const { album, held, carried, over } = c.req.valid("json");
          const wrote = writeHeld(ctx.localFile, album, { held, carried }, over);
          return wrote.kept ? c.json(wrote) : c.json(wrote.now, 409);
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
