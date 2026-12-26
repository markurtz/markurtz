// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's server: the page (from Vite) and the API it calls, on 127.0.0.1 only.
 *
 * Safety, as nothing but this machine's browser should reach it:
 *
 * - It answers only to a Host of 127.0.0.1 or localhost on its port, so a web page can't reach it
 *   through a name that points here (DNS rebinding).
 * - Each launch makes a key, which the address `manage` prints carries once; the server trades it
 *   for a SameSite=Strict cookie, so another site's page can't call the API, and sends no CORS
 *   headers.
 * - It reads and serves files inside the folders the local settings name only, and upload keys
 *   stay in .env: the page never sees them.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { createReadStream, existsSync, statSync } from "node:fs";
import { promisify } from "node:util";
import { extname, sep } from "node:path";
import { Readable } from "node:stream";
import type { HttpBindings } from "@hono/node-server";
import { Hono, type MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { validator } from "hono/validator";
import { z } from "zod";
import { itemOf } from "../catalog/records.ts";
import { parseItemPath } from "@markurtz/media-contract/records";
import { GALLERY_ID } from "@markurtz/media-contract/token";
import { kindOf } from "../meta/files.ts";
import { followDev } from "../shared/dev.ts";
import { InputError } from "../shared/job.ts";
import { editApiOf } from "./edits.ts";
import type { Jobs, News } from "./jobs.ts";
import { cloudApiOf } from "./cloud.ts";
import { placesApiOf } from "./places/routes.ts";
import { timelineApiOf } from "./timeline.ts";
import { heldCounts } from "./albums/held.ts";
import { albumApiOf } from "./albums/routes.ts";
import { albumGone, albumMoved } from "./sync/albums.ts";
import { syncApiOf } from "./sync/routes.ts";
import { cloudEditApiOf } from "./cloud-edit/routes.ts";
import { keptBeside, known, type Local, moveOldSaves, readLocal } from "./albums/local.ts";
import type { ThumbSources } from "./albums/thumbs.ts";
import type { Scanner } from "./scan.ts";
import { SIZES, type Size, thumbOf, thumbType } from "./thumbs.ts";
import { contentDir } from "../shared/site.ts";
import type { Check } from "../site/integration.ts";
import { KEY_COOKIE, sameSecret } from "../shared/key.ts";
import { siteApiOf } from "../site/routes.ts";
import { hostFromEnv } from "../storage.ts";
import { isWorkers, NotSent, type Preview } from "../site/clients/preview.ts";
import { clientsApiOf } from "../site/clients/routes.ts";

export { KEY_COOKIE } from "../shared/key.ts";

/** What the server works with. */
export interface AppContext {
  /** This launch's key. */
  readonly key: string;
  readonly port: number;
  /** Whether jobs use the dev bucket and client Worker: the page's dev switch. */
  readonly mode: { dev: boolean };
  /** How often a quiet event stream says it is still there, in ms (a test's is short). */
  readonly heartbeat?: number;
  /** The local settings file: which folders feed which album. */
  readonly localFile: string;
  readonly jobs: Jobs;
  readonly scanner: Scanner;
  /** Asks for folders with the system's picker; macOS's by default. */
  readonly pickFolders?: () => Promise<string[]>;
  /** Asks for one file with the system's picker; macOS's by default. */
  readonly pickFile?: () => Promise<string | undefined>;
  /** The system the app runs on, in place of the real one (for tests). */
  readonly platform?: string;
  /** Counts what needs attention in albums not opened yet, in the background (off in tests). */
  readonly countUnopened?: boolean;
  /** Drops the client galleries read so far, after a send changes one. */
  readonly forgetGalleries?: () => void;
  /**
   * The .env the old folder settings move from, while they may still wait to (a drive unplugged
   * at the first launch); none when MEDIA_LOCAL names the settings.
   */
  readonly envFile?: string;
  /** Hears the local settings change, to watch their folders. */
  readonly onLocal?: (local: Local) => void;
  /** Where cloud thumbnails come from, in place of the buckets .env names (for tests). */
  readonly thumbs?: Partial<Omit<ThumbSources, "records">>;
  /** Client galleries shown on the dev site as a client sees them: the Worker and its links. */
  readonly preview?: Preview;
  /** Whether the site still draws a page, from its dev server. */
  readonly checkPage?: Check;
}

/**
 * A path the page asked for, if it is in a folder the local settings name.
 *
 * @throws InputError for one outside them all.
 */
export const inFolders = (path: string, localFile: string): string =>
  known(readLocal(localFile), path);

/** A film's type, by its extension. */
const FILM_TYPES: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
};

/**
 * The bytes a Range header asks for, of a file this long: the whole file without one, undefined
 * for a range that can't be met. One range only, as a video element asks.
 */
export const rangeOf = (
  header: string | undefined,
  size: number,
): { start: number; end: number; partial: boolean } | undefined => {
  if (!header) return { start: 0, end: Math.max(0, size - 1), partial: false };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return undefined;
  const [start, end] = m[1]
    ? [Number(m[1]), m[2] ? Math.min(Number(m[2]), size - 1) : size - 1]
    : [Math.max(0, size - Number(m[2])), size - 1];
  return start <= end && start < size ? { start, end, partial: true } : undefined;
};

/**
 * An album as a request names it, tidied once to its item's page path, so the same album typed
 * two ways (a slash at an end) is one album to every file kept for it.
 *
 * @throws InputError for a word that names no item.
 */
export const albumPath = z
  .string()
  .min(1)
  .transform((word) => itemOf(word).path);

/**
 * An album as a request names it where a folder's path can stand in its place (a folder the
 * list shows that is no album yet): an item is tidied to its page path, as {@link albumPath}
 * does, and anything else passes as typed, for the route to refuse in its own words.
 */
export const albumWord = z
  .string()
  .min(1)
  .transform((word) => (parseItemPath(word) ? itemOf(word).path : word));

/** Checks a request's body or query against a schema; a mismatch is an InputError. */
export const checked = <K extends "json" | "query", T extends z.ZodType>(target: K, schema: T) =>
  validator(target, (value) => {
    const got = schema.safeParse(value);
    if (!got.success)
      throw new InputError(
        got.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      );
    return got.data as z.infer<T>;
  });

/** The picker's script: any number of folders, one POSIX path to a line. */
export const PICK_SCRIPT = [
  'set picked to (choose folder with prompt "Add folders" with multiple selections allowed)',
  'set out to ""',
  "repeat with f in picked",
  "set out to out & (POSIX path of f) & linefeed",
  "end repeat",
  "return out",
].join("\n");

/**
 * Asks for folders with macOS's own picker, where Command or Shift picks several at once.
 *
 * @returns The folders, none when the picker was cancelled.
 * @throws InputError on another system, where a path is pasted instead.
 */
export const pickFolders = async (
  platform: string = process.platform,
  ask: (script: string) => Promise<string> = osascript,
): Promise<string[]> => {
  if (platform !== "darwin") throw new InputError("choosing a folder needs macOS: paste its path");
  try {
    return (await ask(PICK_SCRIPT))
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => line.replace(/(.)\/$/, "$1"));
  } catch {
    return [];
  }
};

/* v8 ignore start -- macOS only */
const osascript = async (script: string): Promise<string> =>
  (await promisify(execFile)("osascript", ["-e", script])).stdout;
/* v8 ignore stop */

/** Whether a request comes from the app's own page, by what the browser says of where it came from. */
export const ownPage = (headers: Readonly<Record<string, string>>, port: number): boolean => {
  const site = headers["sec-fetch-site"];
  if (site !== undefined) return site === "same-origin" || site === "none";
  const origin = headers["origin"];
  return (
    origin === undefined ||
    origin === `http://127.0.0.1:${port}` ||
    origin === `http://localhost:${port}`
  );
};

/** The header every answer of the app carries: how a later launch knows this one holds the port. */
export const MANAGE_HEADER = "X-Site-Manager";

/** Headers every answer carries. */
export const SAFE_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
};

/** Lets in only this machine's browser, holding this launch's key. */
export const guard =
  (ctx: AppContext): MiddlewareHandler =>
  async (c, next) => {
    for (const [name, value] of Object.entries(SAFE_HEADERS)) c.header(name, value);
    c.header(MANAGE_HEADER, "1");
    const host = c.req.header("host");
    if (host !== `127.0.0.1:${ctx.port}` && host !== `localhost:${ctx.port}`)
      return c.text("The Site manager answers only at 127.0.0.1.", 403);
    const given = c.req.query("key");
    if (given !== undefined) {
      if (!sameSecret(given, ctx.key))
        return c.text("That key is from another launch of the Site manager.", 403);
      setCookie(c, KEY_COOKIE, ctx.key, { httpOnly: true, sameSite: "Strict", path: "/" });
      const url = new URL(c.req.url);
      url.searchParams.delete("key");
      // One slash: `//name` would be read as another host.
      return c.redirect(`${url.pathname.replace(/^\/+/, "/")}${url.search}`, 303);
    }
    if (!sameSecret(getCookie(c, KEY_COOKIE) ?? "", ctx.key))
      return c.text("Open the address the Site manager printed when it started.", 403);
    // SameSite ignores ports, so another page on this machine would send the cookie too: the app
    // (its API and the page's own files alike) answers only its own page, or an address typed in.
    if (!ownPage(c.req.header(), ctx.port))
      return c.text("Only the Site manager's own pages can call it.", 403);
    await next();
    return undefined;
  };

/** How many event streams one app keeps open at once. */
export const MOST_STREAMS = 8;

/** How often a quiet event stream says it is still there. */
const HEARTBEAT_MS = 20_000;

/** What the page says of a file whose picture can't be drawn. */
export const UNREADABLE_REASON = "This file can't be read";

/** The answer's header that carries the reason, on a stand-in thumbnail. */
export const UNREADABLE_HEADER = "X-Thumb-Unreadable";

/** The stand-in for a file that can't be drawn: a grey tile with a struck-through picture. */
export const UNREADABLE_THUMB = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" role="img" aria-label="${UNREADABLE_REASON}"><rect width="480" height="320" fill="#2a2f3a"/><g fill="none" stroke="#8b93a5" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><rect x="170" y="100" width="140" height="120" rx="10"/><path d="M150 250 330 70"/></g></svg>`;

/** The event streams open, by the app's jobs. */
const streams = new WeakMap<Jobs, number>();

/** The API, by itself, so the page's client knows its types. */
const apiOf = (ctx: AppContext) => {
  // Every write to the live site asks this app's Dev switch, wherever it is made.
  followDev(() => ctx.mode.dev);
  moveOldSaves(ctx.localFile);
  /** Tells the app and the page of settings a page's rename or delete wrote, when it wrote any. */
  const settled = (saved: Local | undefined): void => {
    if (!saved) return;
    ctx.onLocal?.(saved);
    ctx.jobs.tell({ type: "library" });
  };
  return new Hono()
    .get("/mode", (c) => c.json({ dev: ctx.mode.dev }))
    .put("/dev", checked("json", z.strictObject({ dev: z.boolean() })), (c) => {
      ctx.mode.dev = c.req.valid("json").dev;
      return c.json({ dev: ctx.mode.dev });
    })
    .post("/pick-folders", async (c) => c.json({ paths: await (ctx.pickFolders ?? pickFolders)() }))
    .get(
      "/thumb",
      checked(
        "query",
        z.object({ file: z.string(), size: z.enum(Object.keys(SIZES) as [Size, ...Size[]]) }),
      ),
      async (c) => {
        const { file, size } = c.req.valid("query");
        const here = inFolders(file, ctx.localFile);
        let thumb: string;
        try {
          thumb = await thumbOf(ctx.scanner.tool, here, size);
        } catch (error) {
          // A file that is there and can't be drawn (empty, text named .jpg, a RAW with no
          // picture in it) shows a stand-in with the reason, not a broken image.
          if (error instanceof InputError || !existsSync(here)) throw error;
          return c.body(UNREADABLE_THUMB, 200, {
            "Content-Type": "image/svg+xml",
            "Cache-Control": "no-store",
            [UNREADABLE_HEADER]: UNREADABLE_REASON,
          });
        }
        const tag = `"${thumb.slice(thumb.lastIndexOf(sep) + 1)}"`;
        if (c.req.header("if-none-match") === tag) return c.body(null, 304);
        return c.body(Readable.toWeb(createReadStream(thumb)) as ReadableStream, 200, {
          "Content-Type": thumbType(size),
          "Cache-Control": "private, no-cache",
          ETag: tag,
          "Content-Length": String(statSync(thumb).size),
        });
      },
    )
    .get("/film", checked("query", z.object({ file: z.string() })), (c) => {
      const file = inFolders(c.req.valid("query").file, ctx.localFile);
      if (kindOf(file) !== "video") throw new InputError(`${file} isn't a film`);
      const stat = statSync(file, { throwIfNoEntry: false });
      if (!stat) throw new InputError(`${file} isn't there any more`);
      // A folder named like a film is no film to play.
      if (!stat.isFile()) throw new InputError(`${file} isn't a film`);
      const { size } = stat;
      const range = rangeOf(c.req.header("range"), size);
      if (!range) return c.body(null, 416, { "Content-Range": `bytes */${size}` });
      const { start, end, partial } = range;
      const type = FILM_TYPES[extname(file).slice(1).toLowerCase()] as string;
      if (size === 0) return c.body(null, 200, { "Content-Type": type, "Content-Length": "0" });
      return c.body(
        Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream,
        partial ? 206 : 200,
        {
          "Content-Type": type,
          "Accept-Ranges": "bytes",
          "Content-Length": String(end - start + 1),
          "Cache-Control": "private, no-cache",
          ...(partial ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
        },
      );
    })
    .post(
      "/clients/preview",
      checked(
        "json",
        z.strictObject({
          gallery: z.string().regex(GALLERY_ID, "not a gallery's id"),
          as: z
            .strictObject({
              download: z.boolean(),
              shareOne: z.boolean(),
              shareSets: z.boolean(),
            })
            .optional(),
        }),
      ),
      async (c) => {
        if (!ctx.preview) throw new InputError("galleries can't be shown here");
        const { gallery, as } = c.req.valid("json");
        const { preview } = ctx;
        try {
          // A gallery not sent yet is drafted from its folder first, which takes a while.
          const url = await ctx.jobs.run(
            `Showing ${gallery}`,
            (job) => preview.link(gallery, as, job),
            c.req.raw.signal,
          );
          return c.json({ url });
        } catch (e) {
          throw e instanceof NotSent ? new InputError(e.message) : e;
        }
      },
    )
    .get("/jobs", (c) => c.json(ctx.jobs.list()))
    .post("/jobs/:id/stop", (c) => {
      ctx.jobs.stop(Number(c.req.param("id")));
      return c.json({ stopped: true });
    })
    .route("/", albumApiOf(ctx))
    .route("/", placesApiOf(ctx))
    .route("/", editApiOf(ctx))
    .route("/", cloudApiOf(ctx))
    .route("/", syncApiOf(ctx))
    .route("/", cloudEditApiOf(ctx))
    .route("/", timelineApiOf(ctx))
    .route("/", clientsApiOf(ctx))
    .route(
      "/site",
      siteApiOf({
        content: contentDir(),
        host: hostFromEnv,
        ...keptBeside(ctx.localFile),
        ...(ctx.checkPage ? { check: ctx.checkPage } : {}),
        // How many picture edits each album holds, read as Changes is: its count includes them.
        held: heldCounts.bind(undefined, ctx.localFile),
        // A page renamed or deleted in the panel: its folders, waiting edits and history follow.
        moved: (from, to) => settled(albumMoved(ctx.localFile, from, to)),
        gone: (path) => settled(albumGone(ctx.localFile, path)),
      }),
    )
    .get("/events", (c) => {
      // A few pages at once: a page left open in many tabs, or one that never lets go, can't
      // hold every connection the browser has for this address.
      const open = streams.get(ctx.jobs) ?? 0;
      if (open >= MOST_STREAMS)
        return c.json({ error: `${MOST_STREAMS} pages are hearing the news already` }, 429);
      streams.set(ctx.jobs, open + 1);
      return streamSSE(c, async (stream) => {
        const gone = Promise.withResolvers<void>();
        stream.onAbort(() => gone.resolve());
        // A line that can't be written means the page has gone: the stream ends.
        const write = (event: string, data: string): void => {
          stream.writeSSE({ event, data }).catch(gone.resolve);
        };
        const stop = ctx.jobs.listen((news: News) => write(news.type, JSON.stringify(news)));
        // A line now and then keeps the stream open through quiet spells, and finds a page gone.
        const beat = setInterval(() => write("beat", ""), ctx.heartbeat ?? HEARTBEAT_MS);
        try {
          // A page that left before this point is never waited for.
          if (!stream.aborted) await gone.promise;
        } finally {
          clearInterval(beat);
          stop();
          streams.set(ctx.jobs, (streams.get(ctx.jobs) ?? 1) - 1);
        }
      });
    });
};

/**
 * The client Worker's addresses on the dev site, `/clients/api/` and `/s/<token>`, answered by
 * the preview's own Worker for this machine's browser alone, as the rest of the tool is.
 */
export const workerOf = (ctx: AppContext) =>
  new Hono().use(guard(ctx)).all("*", (c) => {
    const { pathname } = new URL(c.req.url);
    if (!ctx.preview || !isWorkers(pathname)) return c.text("Not found", 404);
    return ctx.preview.answer(c.req.raw);
  });

/**
 * What an error answers: a refusal of what was sent is 400, as is a request Hono couldn't read
 * (a body that isn't JSON or a form); anything else is the tool's own fault, 500.
 */
export const statusOf = (error: Error): 400 | 500 =>
  error instanceof InputError || (error instanceof HTTPException && error.status < 500) ? 400 : 500;

/** The API's type, for the page's client. */
export type Api = ReturnType<typeof apiOf>;

/** The app: the guard, the API under /api, and the way in at /start. */
export const appOf = (ctx: AppContext) =>
  new Hono<{ Bindings: HttpBindings }>()
    .use(guard(ctx))
    .route("/api", apiOf(ctx))
    // The address manage prints: the guard has traded its key for the cookie, so on to the site.
    .get("/start", (c) => c.redirect("/", 303))
    .onError((error, c) => {
      const status = statusOf(error);
      // A fault of the tool's own is said in the terminal too, with where it came from.
      if (status === 500) console.warn(`${c.req.method} ${c.req.path} failed:`, error);
      return c.json({ error: error.message }, status);
    })
    .all("*", (c) => c.text("Not found", 404));
