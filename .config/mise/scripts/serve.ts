// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Serves the built site the way GitHub Pages does: under its base path (WEB_BASE_PATH, such as
 * `/markurtz/`), folders answer with their index.html, a folder without its slash redirects, and
 * any missing path gets 404.html with status 404. The end-to-end tests run against it.
 *
 * Usage: node .config/mise/scripts/serve.ts [--port 4173] [--dir out]
 *
 * @module
 */

import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { parseArgs } from "node:util";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

/** The base path with a slash at each end. */
export const basePath = (value = ""): string =>
  `/${value.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const { values } = parseArgs({
  options: { port: { type: "string", default: "4173" }, dir: { type: "string", default: "out" } },
});
const root = values.dir;
const base = basePath(process.env["WEB_BASE_PATH"]);

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const send = (status: number, file: string): void => {
    res.writeHead(status, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  };
  const notFound = (): void =>
    isFile(join(root, "404.html"))
      ? send(404, join(root, "404.html"))
      : (res.writeHead(404).end(), undefined);
  if (!url.pathname.startsWith(base)) return notFound();
  const rel = normalize(decodeURIComponent(url.pathname.slice(base.length))).replace(
    /^(\.\.(\/|$))+/,
    "",
  );
  const path = join(root, rel);
  if (isFile(path)) return send(200, path);
  if (isFile(join(path, "index.html"))) {
    if (!url.pathname.endsWith("/")) {
      res.writeHead(301, { location: `${url.pathname}/${url.search}` }).end();
      return undefined;
    }
    return send(200, join(path, "index.html"));
  }
  return notFound();
}).listen(Number(values.port), "127.0.0.1", () =>
  console.log(`Serving ${root} at http://127.0.0.1:${values.port}${base}`),
);
