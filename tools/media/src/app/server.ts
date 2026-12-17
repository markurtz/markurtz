// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The app's server: the page (from Vite) and the API it calls, on 127.0.0.1 only.
 *
 * Safety, as nothing but this machine's browser should reach it:
 *
 * - It answers only to a Host of 127.0.0.1 or localhost on its port, so a web page can't reach it
 *   through a name that points here (DNS rebinding).
 * - Each launch makes a key, which the address `media` prints carries once; the server trades it
 *   for a SameSite=Strict cookie, so another site's page can't call the API, and sends no CORS
 *   headers.
 * - It reads and serves files inside the library's folders only, and upload keys stay in .env:
 *   the page never sees them.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { timingSafeEqual } from "node:crypto";
import type { HttpBindings } from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import { Hono, type MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import { validator } from "hono/validator";
import { z } from "zod";
import { galleriesIn } from "../catalog/links.ts";
import { listItems } from "../catalog/list.ts";
import { clientFromEnv } from "../shared/client.ts";
import { kindOf } from "../meta/files.ts";
import { InputError } from "../shared/job.ts";
import { editApiOf } from "./edits.ts";
import type { Jobs, News } from "./jobs.ts";
import { cloudApiOf } from "./cloud.ts";
import { readLibrary, writeLibrary, type Library } from "./library.ts";
import { type FolderView, scanFolder, type Scanner } from "./scan.ts";
import { SIZES, type Size, thumbOf } from "./thumbs.ts";

/** The cookie the launch key lives in. */
export const KEY_COOKIE = "media_key";

/** What the server works with. */
export interface AppContext {
  /** This launch's key. */
  readonly key: string;
  readonly port: number;
  /** Whether jobs use the dev bucket and client Worker: the page's dev switch. */
  readonly mode: { dev: boolean };
  /** The .env the library lives in. */
  readonly envFile: string;
  readonly jobs: Jobs;
  readonly scanner: Scanner;
  /** Asks for folders with the system's picker; macOS's by default. */
  readonly pickFolders?: () => Promise<string[]>;
  /** Drops the client galleries read so far, after a send changes one. */
  readonly forgetGalleries?: () => void;
  /** Hears the library change, to watch its folders. */
  readonly onLibrary?: (library: Library) => void;
  /** Serves the page: Vite's middleware. */
  readonly page?: (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
}

/** One folder of the library's tree. */
export interface TreeFolder {
  readonly path: string;
  /** Its path from its library folder; empty for the library folder itself. */
  readonly name: string;
  /** How many pictures, films and PDFs are directly in it. */
  readonly files: number;
}

/** Whether two secrets match, in constant time. */
const sameSecret = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A library folder and every folder beneath it holding pictures, films or PDFs. */
export const treeOf = (root: string): TreeFolder[] => {
  const out: TreeFolder[] = [];
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).filter(
      (e) => !e.name.startsWith("."),
    );
    const files = entries.filter(
      (e) => e.isFile() && /^(?:raw|image|video|pdf)$/.test(kindOf(e.name)),
    );
    out.push({ path: dir, name: relative(root, dir), files: files.length });
    for (const e of entries.toSorted((a, b) => a.name.localeCompare(b.name)))
      if (e.isDirectory()) walk(join(dir, e.name));
  };
  walk(root);
  return out;
};

/**
 * A path the page asked for, if it is inside the library.
 *
 * @throws InputError for one outside it.
 */
export const inLibrary = (path: string, envFile: string): string => {
  const at = resolve(path);
  if (!readLibrary(envFile).folders.some((f) => at === f || at.startsWith(f + sep)))
    throw new InputError(`${at} is not in the library`);
  return at;
};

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

/** The library as the page shows it: with the folders that are gone, and the dev switch. */
const libraryView = (library: Library, ctx: AppContext) => ({
  ...library,
  gone: library.folders.filter((f) => !existsSync(f)),
  dev: ctx.mode.dev,
});

/** The picker's script: any number of folders, one POSIX path to a line. */
export const PICK_SCRIPT = [
  'set picked to (choose folder with prompt "Add folders to the library" with multiple selections allowed)',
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

/** Lets in only this machine's browser, holding this launch's key. */
const guard =
  (ctx: AppContext): MiddlewareHandler =>
  async (c, next) => {
    const host = c.req.header("host");
    if (host !== `127.0.0.1:${ctx.port}` && host !== `localhost:${ctx.port}`)
      return c.text("The media app answers only at 127.0.0.1.", 403);
    const given = c.req.query("key");
    if (given !== undefined) {
      if (!sameSecret(given, ctx.key))
        return c.text("That key is from another launch of the media app.", 403);
      setCookie(c, KEY_COOKIE, ctx.key, { httpOnly: true, sameSite: "Strict", path: "/" });
      const url = new URL(c.req.url);
      url.searchParams.delete("key");
      // One slash: `//name` would be read as another host.
      return c.redirect(`${url.pathname.replace(/^\/+/, "/")}${url.search}`, 303);
    }
    if (!sameSecret(getCookie(c, KEY_COOKIE) ?? "", ctx.key))
      return c.text("Open the address the media app printed when it started.", 403);
    // SameSite ignores ports, so another page on this machine would send the cookie too: the API
    // answers only the app's own page (or an address typed in).
    if (c.req.path.startsWith("/api/") && !ownPage(c.req.header(), ctx.port))
      return c.text("Only the media app's own page can call it.", 403);
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    return undefined;
  };

/** The API, by itself, so the page's client knows its types. */
const apiOf = (ctx: AppContext) =>
  new Hono()
    .get("/library", (c) => c.json(libraryView(readLibrary(ctx.envFile), ctx)))
    .put(
      "/library",
      checked(
        "json",
        z.strictObject({ folders: z.array(z.string()), timeline: z.array(z.string()) }),
      ),
      (c) => {
        const library = writeLibrary(c.req.valid("json"), ctx.envFile);
        ctx.onLibrary?.(library);
        return c.json(libraryView(library, ctx));
      },
    )
    .put("/dev", checked("json", z.strictObject({ dev: z.boolean() })), (c) => {
      ctx.mode.dev = c.req.valid("json").dev;
      return c.json(libraryView(readLibrary(ctx.envFile), ctx));
    })
    .post("/pick-folders", async (c) => c.json({ paths: await (ctx.pickFolders ?? pickFolders)() }))
    .get("/tree", (c) =>
      c.json(
        readLibrary(ctx.envFile)
          .folders.filter((root) => existsSync(root))
          .map((root) => ({ root, folders: treeOf(root) })),
      ),
    )
    .get("/items", async (c) => {
      let galleries: string[] = [];
      try {
        galleries = await galleriesIn(clientFromEnv(ctx.mode.dev));
      } catch {
        // No client bucket here (such as in CI): the items have no galleries.
      }
      return c.json({ items: listItems(), galleries });
    })
    .get("/folder", checked("query", z.object({ path: z.string() })), async (c) => {
      const folder = inLibrary(c.req.valid("query").path, ctx.envFile);
      const view: FolderView = await ctx.jobs.run(
        `Reading ${relative(dirnameOfLibrary(folder, ctx.envFile), folder) || folder}`,
        (job) => scanFolder(ctx.scanner, folder, readLibrary(ctx.envFile).folders, job),
        c.req.raw.signal,
      );
      return c.json(view);
    })
    .get(
      "/thumb",
      checked(
        "query",
        z.object({ file: z.string(), size: z.enum(Object.keys(SIZES) as [Size, ...Size[]]) }),
      ),
      async (c) => {
        const { file, size } = c.req.valid("query");
        const thumb = await thumbOf(ctx.scanner.tool, inLibrary(file, ctx.envFile), size);
        const tag = `"${thumb.slice(thumb.lastIndexOf(sep) + 1)}"`;
        if (c.req.header("if-none-match") === tag) return c.body(null, 304);
        return c.body(Readable.toWeb(createReadStream(thumb)) as ReadableStream, 200, {
          "Content-Type": "image/webp",
          "Cache-Control": "private, no-cache",
          ETag: tag,
          "Content-Length": String(statSync(thumb).size),
        });
      },
    )
    .get("/jobs", (c) => c.json(ctx.jobs.list()))
    .post("/jobs/:id/stop", (c) => {
      ctx.jobs.stop(Number(c.req.param("id")));
      return c.json({ stopped: true });
    })
    .route("/", editApiOf(ctx))
    .route("/", cloudApiOf(ctx))
    .get("/events", (c) =>
      streamSSE(c, async (stream) => {
        const send = (news: News): void => {
          void stream.writeSSE({ event: news.type, data: JSON.stringify(news) });
        };
        const stop = ctx.jobs.listen(send);
        await new Promise<void>((done) => {
          stream.onAbort(() => done());
        });
        stop();
      }),
    );

/** The library folder a path is in, for naming it shortly. */
const dirnameOfLibrary = (path: string, envFile: string): string =>
  resolve(
    readLibrary(envFile).folders.find((f) => path === f || path.startsWith(f + sep)) ?? path,
    "..",
  );

/** The API's type, for the page's client. */
export type Api = ReturnType<typeof apiOf>;

/** The app: the guard, the API under /api, and the page. */
export const appOf = (ctx: AppContext) =>
  new Hono<{ Bindings: HttpBindings }>()
    .use(guard(ctx))
    .route("/api", apiOf(ctx))
    .onError((error, c) =>
      c.json({ error: error.message }, error instanceof InputError ? 400 : 500),
    )
    .all("*", (c) => {
      const { page } = ctx;
      if (!page || !c.env?.incoming) return c.text("Not found", 404);
      page(c.env.incoming, c.env.outgoing, () => {
        c.env.outgoing.writeHead(404).end("Not found");
      });
      return RESPONSE_ALREADY_SENT;
    });
