// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The media host as the dev site sees it. The Site manager starts the site with its media base at
 * the tool's own address, `/_manage/media/`: a file staged on this machine (its web copies made,
 * not uploaded yet) is served from the staging folder, and every other one is sent on to the real
 * media host. So a staged picture shows on the dev site at once, and nothing else changes.
 *
 * It answers only to a Host of 127.0.0.1 or localhost on its port and to a browser holding this
 * launch's key, like the rest of the tool, and serves nothing outside the staging folder.
 *
 * @module
 */

import { createReadStream, realpathSync, statSync } from "node:fs";
import { extname, join, sep } from "node:path";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { ownPage, rangeOf, SAFE_HEADERS } from "../app/server.ts";
import { KEY_COOKIE, sameSecret } from "../shared/key.ts";
import { REAL_BASE } from "../shared/site.ts";

/** The media host when PUBLIC_MEDIA_BASE doesn't name one: the site's own (siteConfig.media). */
export const MEDIA_HOST = "https://media.markurtz.com/";

/** Where the dev site asks for its media: the tool's own address. */
export const localBase = (port: number): string => `http://127.0.0.1:${port}/_manage/media/`;

/** The real media host: PUBLIC_MEDIA_BASE from .env, with its trailing slash, else the site's. */
export const hostOf = (env: NodeJS.ProcessEnv = process.env): string => {
  const base = env[REAL_BASE]?.trim() || env["PUBLIC_MEDIA_BASE"]?.trim() || MEDIA_HOST;
  return base.endsWith("/") ? base : `${base}/`;
};

/**
 * Points the dev site's media at the tool, for the code that reads it through `process.env` (a
 * page's downloads) as well as `import.meta.env`; the real base is kept in REAL_BASE. Gives the
 * real host.
 */
export const pointAtLocal = (port: number, env: NodeJS.ProcessEnv = process.env): string => {
  const host = hostOf(env);
  const real = env["PUBLIC_MEDIA_BASE"]?.trim();
  if (real && env[REAL_BASE] === undefined) env[REAL_BASE] = real;
  env["PUBLIC_MEDIA_BASE"] = localBase(port);
  return host;
};

/** A file's type, by its extension, for the copies the site shows. */
export const TYPES: Readonly<Record<string, string>> = {
  avif: "image/avif",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  json: "application/json",
  mp4: "video/mp4",
  pdf: "application/pdf",
  png: "image/png",
  webp: "image/webp",
  zip: "application/zip",
};

/** A file's type by its extension; any other is plain bytes. */
export const typeOf = (file: string): string =>
  TYPES[extname(file).slice(1).toLowerCase()] ?? "application/octet-stream";

/** A key's parts, if every one is a plain name: none empty, hidden or climbing out. */
export const partsOf = (key: string): string[] | undefined => {
  const parts = key.split("/");
  return parts.every((p) => p !== "" && !p.startsWith(".") && !p.includes("\\"))
    ? parts
    : undefined;
};

/** Whether a real path is inside the folder. */
const within = (folder: string, file: string): boolean => file.startsWith(folder + sep);

/** What the media routes need. */
export interface MediaContext {
  readonly port: number;
  /** The staging folder. */
  readonly staged: string;
  /** The real media host, with its trailing slash. */
  readonly host: string;
  /** This launch's key, which the browser holds in its cookie. */
  readonly key: string;
}

/** The media routes, under /_manage/media. */
export const mediaApiOf = (ctx: MediaContext) =>
  new Hono().get("/*", (c) => {
    // The dev site's pages show it; no other site may load it, an answer that sends it on included.
    for (const [name, value] of Object.entries(SAFE_HEADERS)) c.header(name, value);
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    const host = c.req.header("host");
    if (host !== `127.0.0.1:${ctx.port}` && host !== `localhost:${ctx.port}`)
      return c.text("The Site manager answers only at 127.0.0.1.", 403);
    // A staged copy is not on the media host yet: only this launch's own pages may see it.
    if (!sameSecret(getCookie(c, KEY_COOKIE) ?? "", ctx.key))
      return c.text("Open the address the Site manager printed when it started.", 403);
    // The cookie is sent from any page on this machine, whatever its port: only this one may ask.
    if (!ownPage(c.req.header(), ctx.port))
      return c.text("Only the Site manager's own page may ask that.", 403);
    const path = new URL(c.req.url).pathname;
    const at = path.indexOf("/media/");
    if (at === -1) return c.text("Not found", 404);
    let key: string;
    try {
      key = decodeURIComponent(path.slice(at + "/media/".length));
    } catch {
      return c.text("Bad address", 400);
    }
    const parts = partsOf(key);
    if (!parts) return c.text("Not found", 404);
    const file = join(ctx.staged, ...parts);
    const size = statSync(file, { throwIfNoEntry: false });
    if (!size?.isFile())
      return c.redirect(`${ctx.host}${parts.map(encodeURIComponent).join("/")}`, 302);
    // A link in the staging folder is served only if it stays inside it.
    if (!within(realpathSync(ctx.staged), realpathSync(file))) return c.text("Not found", 404);
    // A film asks for the part it plays or seeks to.
    const range = rangeOf(c.req.header("range"), size.size);
    if (!range) return c.body(null, 416, { "Content-Range": `bytes */${size.size}` });
    const { start, end, partial } = range;
    const head = { "Content-Type": typeOf(file), "Cache-Control": "no-store" };
    if (size.size === 0) return c.body(null, 200, { ...head, "Content-Length": "0" });
    return c.body(
      Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream,
      partial ? 206 : 200,
      {
        ...head,
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
        ...(partial ? { "Content-Range": `bytes ${start}-${end}/${size.size}` } : {}),
      },
    );
  });
