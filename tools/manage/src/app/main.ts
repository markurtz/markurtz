// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Starts the Site manager: `manage [--dev] [--port <n>] [--no-open]`. It starts the site's own dev
 * server on 127.0.0.1 with the Site manager's integration (src/site/), prints the address with this
 * launch's key, and opens it in the browser. The dev server redraws the site as its files change,
 * the panel's code included.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { getRequestListener, type HttpBindings } from "@hono/node-server";
import { dev } from "astro";
import { Hono } from "hono";
import { GeoNamesService } from "../meta/online.ts";
import { Gazetteer } from "../meta/places.ts";
import { placesDir } from "./places/routes.ts";
import { fileHash } from "../sync/make/file.ts";
import { hasGainMap } from "../sync/make/image.ts";
import { isWide } from "../sync/read.ts";
import { probe } from "../sync/make/video.ts";
import { claimPort, thisMachine } from "./busy.ts";
import { CachedExifTool, Caches } from "./cache.ts";
import { Jobs } from "./jobs.ts";
import { foldersOf, keptBeside, LOCAL_FILE, readLocal } from "./albums/local.ts";
import { ENV_FILE, moveOldSettings, OLD_FILE } from "./albums/migrate.ts";
import { type AppContext, appOf, workerOf } from "./server.ts";
import { galleryReader } from "./status.ts";
import { watchFolders } from "./watch.ts";
import { contentDir, siteDir } from "../shared/site.ts";
import { BASE, type Check, siteManager } from "../site/integration.ts";
import { localBase, mediaApiOf, pointAtLocal } from "../site/media.ts";
import { STAGED_ENV } from "../storage.ts";
import { clientFromEnv } from "../shared/client.ts";
import { previewOf, readingOf } from "../site/clients/preview.ts";

/** The port the app takes unless told another. */
/**
 * The gazetteer, its answers kept beside the settings so a launch starts with the places it knew,
 * and the place service, on while the local settings name a GeoNames account (or MEDIA_GEONAMES
 * does) and don't turn it off.
 */
const placesOf = (tool: CachedExifTool, localFile: string): Gazetteer => {
  const places = new Gazetteer(tool, join(placesDir(localFile), "lookups.json"));
  let read = { at: 0, account: undefined as string | undefined };
  const account = (): string | undefined => {
    // The settings are read again at most every few seconds: Settings may change them.
    if (Date.now() - read.at > 3000) {
      const own = readLocal(localFile).places;
      read = {
        at: Date.now(),
        account: own?.off ? undefined : (own?.account ?? process.env["MEDIA_GEONAMES"]),
      };
    }
    return read.account || undefined;
  };
  places.online = new GeoNamesService({ account, file: join(placesDir(localFile), "names.json") });
  return places;
};

export const PORT = 5180;

/** How many exiftools read side by side: half the cores, from 2 to 6. */
export const readers = (cores: number = availableParallelism()): number =>
  Math.max(2, Math.min(6, Math.floor(cores / 2)));

/** How `manage` is started. */
export interface Launch {
  readonly dev: boolean;
  readonly port: number;
  readonly open: boolean;
}

/**
 * The launch's flags.
 *
 * @throws For a flag that isn't one, or a port that isn't a number.
 */
export const launchOf = (args: readonly string[]): Launch => {
  const { values } = parseArgs({
    args: [...args],
    options: {
      dev: { type: "boolean", default: false },
      port: { type: "string", default: String(PORT) },
      "no-open": { type: "boolean", default: false },
    },
    strict: true,
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error(`--port takes a port number, not "${values.port}"`);
  return { dev: values.dev, port, open: !values["no-open"] };
};

/* v8 ignore start -- the launch itself; its parts are tested on their own */
const main = async (): Promise<void> => {
  const launch = launchOf(process.argv.slice(2));
  // A taken port is said plainly before anything starts, and an earlier launch can be stopped.
  if (!(await claimPort(launch.port, thisMachine(process.env["MEDIA_LOCAL"] ?? LOCAL_FILE))))
    process.exit(1);
  const key = randomBytes(24).toString("base64url");
  // The end-to-end test points the app at local settings of its own; only the real file is ever
  // moved from .env.
  const own = process.env["MEDIA_LOCAL"];
  const localFile = own ?? LOCAL_FILE;
  const moved = own === undefined ? moveOldSettings(ENV_FILE) : undefined;
  if (moved?.moved === false)
    console.log(
      `The folder settings in .env wait to move until every library folder is here. Plug in each one, or move without them from the app:\n    ${moved.missing.join("\n    ")}`,
    );
  else if (moved) {
    console.log(`Moved the folders in .env and their ${OLD_FILE} files into ${localFile}.`);
    for (const d of moved.dropped) console.log(`  Not kept whole: ${d}`);
    console.log(
      `  The full report is in ${moved.report}. Nothing reads the old files now; delete them when you like.`,
    );
  }
  const caches = new Caches();
  const tool = new CachedExifTool(caches, process.env["MEDIA_EXIFTOOL"] ?? "exiftool", readers());
  const mode = { dev: launch.dev };
  const jobs = new Jobs(() => ({ dev: mode.dev }));
  const galleries = { dev: galleryReader(true), production: galleryReader(false) };
  const watching = (folders: readonly string[]): (() => void) =>
    watchFolders(
      folders,
      (folder) => jobs.tell({ type: "changed", folder }),
      () => jobs.tell({ type: "library" }),
    );
  let unwatch = watching(foldersOf(readLocal(localFile)));
  // The site's page check, once its dev server is up.
  let check: Check | undefined;
  const ctx: AppContext = {
    key,
    port: launch.port,
    mode,
    localFile,
    jobs,
    scanner: {
      tool,
      places: placesOf(tool, localFile),
      probe: (file) => caches.answer(file, "ffprobe", () => probe(file)),
      hash: (file) => caches.answer(file, "sha256", () => fileHash(file)),
      hdr: (file) => caches.answer(file, "hdr", () => hasGainMap(file)),
      wide: (file) => caches.answer(file, "wide", () => isWide(file)),
      gallery: (id) => (mode.dev ? galleries.dev : galleries.production)(id),
    },
    forgetGalleries: () => {
      galleries.dev.forget();
      galleries.production.forget();
    },
    ...(own === undefined ? { envFile: ENV_FILE } : {}),
    onLocal: (local) => {
      unwatch();
      unwatch = watching(foldersOf(local));
    },
    // A client gallery shows on the dev site through the client Worker's own code, reading the
    // galleries Production or Dev holds now, and never writing.
    preview: previewOf({
      storage: () => readingOf(clientFromEnv(mode.dev).storage),
      site: (path) => fetch(`http://127.0.0.1:${launch.port}${path}`),
    }),
    checkPage: async (address) => (check ? check(address) : { ok: true }),
  };
  const app = appOf(ctx);
  // The dev site's pictures and downloads come through the tool. A Sync stages its copies here,
  // and Publish uploads them to the real host.
  const host = pointAtLocal(launch.port);
  const { staged } = keptBeside(localFile);
  process.env[STAGED_ENV] = staged;
  const routes = new Hono<{ Bindings: HttpBindings }>()
    .route(`${BASE}/media`, mediaApiOf({ port: launch.port, staged, host, key }))
    .route(BASE, app)
    .route("/", workerOf(ctx));
  // The site's own dev server, from the site's folder (its content loaders read paths from there),
  // with the Site manager's integration over its astro.config.
  process.chdir(siteDir());
  const site = await dev({
    root: siteDir(),
    logLevel: "warn",
    server: { host: "127.0.0.1", port: launch.port },
    integrations: [
      siteManager({
        handle: getRequestListener(routes.fetch),
        mediaBase: localBase(launch.port),
        content: contentDir(),
        onCheck: (given) => {
          check = given;
        },
      }),
    ],
  });
  const url = `http://127.0.0.1:${launch.port}${BASE}/start?key=${key}`;
  console.log(`The Site manager${launch.dev ? " (dev)" : ""} is at ${url}\nStop it with Ctrl-C.`);
  if (launch.open)
    execFile(process.platform === "darwin" ? "open" : "xdg-open", [url], () => undefined);
  const stop = async (): Promise<void> => {
    unwatch();
    await site.stop();
    await tool.close();
    caches.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
};

if (import.meta.main) await main();
